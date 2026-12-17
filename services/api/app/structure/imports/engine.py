"""The import engine (B2): validate a parsed file and apply it in the caller's transaction.

One planning function reads the file and the current state of the university and
returns the row errors, the per-sheet counts and the exact list of writes. `preview`
returns that plan; `apply` locks the university, plans again and performs the writes, so
the two can never disagree.

The import only adds and updates. It never deletes, never clears a value, never resets a
password, never changes a role and never deactivates an account: an empty optional cell
means "leave as is". Accounts are created only through `accounts.issue_account`.
"""

import asyncio
import re
import unicodedata
import uuid
from collections.abc import Callable, Iterable, Sequence
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, time
from typing import Any, Final

from sqlalchemy import Select, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import accounts
from app.auth.deps import Principal
from app.auth.models import User
from app.auth.realm import ClientInfo
from app.auth.roles import UNIVERSITY_ROLES, UniversityRole, is_at_least
from app.auth.service import normalize_login
from app.db.base import Base
from app.db.models import Building
from app.errors import ApiError
from app.structure.courses import ADMISSION_YEARS
from app.structure.imports.spec import (
    SHEETS,
    SHEETS_BY_NAME,
    STAFF_ROLES,
    Column,
    ParsedFile,
    Row,
    RowError,
    Sheet,
)
from app.structure.models import (
    CODE_MAX,
    DEFAULT_LESSON_TYPE,
    LESSON_TYPES,
    NAME_MAX,
    WEEK_PARITIES,
    Department,
    Faculty,
    FacultyStaff,
    GroupMember,
    Lesson,
    Room,
    StructureImport,
    StudyGroup,
    Subject,
    Term,
)

# Codes the engine itself reports; the parser adds `formula_not_allowed` and `too_long`.
ENGINE_ERROR_CODES: Final = frozenset(
    {
        "required",
        "too_long",  # a value that only grows past the limit when normalized (NFKC)
        "invalid_code",
        "invalid_login",
        "invalid_role",
        "invalid_year",
        "invalid_weekday",
        "invalid_time",
        "invalid_time_range",
        "invalid_week_parity",
        "invalid_lesson_type",
        "invalid_date",
        "invalid_date_range",
        "unknown_term",
        "duplicate_in_file",
        "unknown_faculty",
        "unknown_department",
        "unknown_group",
        "unknown_subject",
        "unknown_teacher",
        "unknown_curator",
        "unknown_room",
        "not_a_teacher",
        "not_a_curator",
        "role_mismatch",
        "faculty_required",
        "faculty_not_allowed",
        "room_incomplete",
    }
)

STUDENT_ROLES: Final = ("student", "group_leader")
IN_CHUNK: Final = 1000  # values per IN (...) list
HASH_THREADS: Final = 4  # Argon2id runs off the event loop, at most this many at once
_LOCK_SQL: Final = text(
    "SELECT pg_advisory_xact_lock("
    "hashtextextended('structure_import:' || current_university_id()::text, 0))"
)
_CODE_PATTERN: Final = re.compile(rf"[^\W_][\w .\-/]{{0,{CODE_MAX - 1}}}")
_TIME_PATTERN: Final = re.compile(r"([0-9]{1,2}):([0-9]{2})(?::00)?")
_WEEKDAY_PATTERN: Final = re.compile(r"[0-9]{1,2}")
_ISO_DATE_PATTERN: Final = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})(?:T00:00:00)?")
_DOTTED_DATE_PATTERN: Final = re.compile(r"([0-9]{1,2})\.([0-9]{1,2})\.([0-9]{4})")
_UNIQUE_VIOLATION: Final = "23505"
_FOREIGN_KEY_VIOLATION: Final = "23503"


# --- results -------------------------------------------------------------------------


@dataclass(frozen=True)
class Counts:
    created: int
    updated: int
    unchanged: int


@dataclass(frozen=True)
class Preview:
    errors: list[RowError]  # sorted: sheet order of spec.SHEETS, then row, then column
    counts: dict[str, Counts]  # one entry per sheet present in the file
    new_accounts: int  # how many accounts would be issued


@dataclass(frozen=True)
class IssuedCredential:
    login: str
    full_name: str
    role: str
    temporary_password: str

    def __repr__(self) -> str:  # never print the password by accident
        return f"IssuedCredential(login={self.login!r}, role={self.role!r})"


@dataclass(frozen=True)
class Applied:
    import_id: uuid.UUID
    counts: dict[str, Counts]
    credentials: list[IssuedCredential]  # only accounts created by this import


class ImportRejected(Exception):  # noqa: N818  # the name is the API contract
    """The file has row errors; nothing was written."""

    def __init__(self, preview: Preview) -> None:
        super().__init__(f"import rejected: {len(preview.errors)} row error(s)")
        self.preview = preview


def import_conflict() -> ApiError:
    return ApiError(409, "import_conflict", "The data changed during the import, try again")


# --- normalization (pure) ----------------------------------------------------------


def squash(value: str) -> str:
    """NFKC, trimmed, inner whitespace collapsed to one space. Case is kept."""
    return " ".join(unicodedata.normalize("NFKC", value).split())


def normalize_code(value: str) -> str:
    return squash(value).upper()


def valid_code(code: str) -> bool:
    """1-32 chars: a letter or digit first, then letters, digits, space, `-_./`."""
    return _CODE_PATTERN.fullmatch(code) is not None


def parse_time(value: str) -> time | None:
    """`H:MM`, `HH:MM` or `HH:MM:00`, 00:00..23:59."""
    match = _TIME_PATTERN.fullmatch(squash(value))
    if match is None:
        return None
    hour, minute = int(match[1]), int(match[2])
    if hour > 23 or minute > 59:
        return None
    return time(hour, minute)


def parse_weekday(value: str) -> int | None:
    text_value = squash(value)
    if _WEEKDAY_PATTERN.fullmatch(text_value) is None:
        return None
    weekday = int(text_value)
    return weekday if 1 <= weekday <= 7 else None


def parse_year(value: str) -> int | None:
    text_value = squash(value)
    if not (text_value.isascii() and text_value.isdigit()):
        return None
    year = int(text_value)
    return year if year in ADMISSION_YEARS else None


def parse_week_parity(value: str) -> str | None:
    parity = squash(value).lower() or "all"
    return parity if parity in WEEK_PARITIES else None


def parse_lesson_type(value: str) -> str | None:
    lesson_type = squash(value).lower()
    return lesson_type if lesson_type in LESSON_TYPES else None


def parse_date(value: str) -> date | None:
    """`YYYY-MM-DD` (also what a date cell gives, with a midnight time) or `DD.MM.YYYY`."""
    text_value = squash(value)
    if match := _ISO_DATE_PATTERN.fullmatch(text_value):
        year, month, day = int(match[1]), int(match[2]), int(match[3])
    elif match := _DOTTED_DATE_PATTERN.fullmatch(text_value):
        day, month, year = int(match[1]), int(match[2]), int(match[3])
    else:
        return None
    try:
        return datetime(year, month, day).date()
    except ValueError:  # 31 February, month 13, year 0
        return None


def clean_file_name(name: str | None) -> str | None:
    """Last path component, without control/format characters, at most 255 chars."""
    if not name:
        return None
    base = re.split(r"[/\\]", name)[-1]
    kept = "".join(ch for ch in base if unicodedata.category(ch) not in ("Cc", "Cf", "Zl", "Zp"))
    return kept.strip()[:NAME_MAX] or None


def _chunks(values: Iterable[Any]) -> list[list[Any]]:
    ordered = sorted(set(values), key=str)
    return [ordered[i : i + IN_CHUNK] for i in range(0, len(ordered), IN_CHUNK)]


def _is_role_at_least(role: str, minimum: UniversityRole) -> bool:
    return role in UNIVERSITY_ROLES and is_at_least(role, minimum)


# --- the plan ----------------------------------------------------------------------


@dataclass(frozen=True)
class _Login:
    """A reference to an account by login, resolved to its id at write time (new
    accounts get their id only from `issue_account`)."""

    login: str


@dataclass(frozen=True)
class _Write:
    stage: int  # writes are flushed stage by stage, so every reference exists first
    model: type[Base]
    target: Base | None  # existing row to update; None = insert
    values: dict[str, Any]


@dataclass(frozen=True)
class _NewAccount:
    login: str
    full_name: str
    role: str


@dataclass
class _Plan:
    errors: list[RowError]
    counts: dict[str, Counts]
    accounts: list[_NewAccount]
    writes: list[_Write]

    @property
    def preview(self) -> Preview:
        return Preview(errors=self.errors, counts=self.counts, new_accounts=len(self.accounts))


@dataclass
class _Snapshot:
    """The rows of the current university the file can refer to, read in bulk."""

    terms: dict[str, Term] = field(default_factory=dict)
    faculties: dict[str, Faculty] = field(default_factory=dict)
    departments: dict[str, Department] = field(default_factory=dict)
    users: dict[str, User] = field(default_factory=dict)
    faculty_staff: dict[uuid.UUID, FacultyStaff] = field(default_factory=dict)
    groups: dict[str, StudyGroup] = field(default_factory=dict)
    subjects: dict[str, Subject] = field(default_factory=dict)
    memberships: dict[uuid.UUID, GroupMember] = field(default_factory=dict)
    buildings: dict[str, uuid.UUID] = field(default_factory=dict)
    rooms: dict[tuple[str, str], uuid.UUID] = field(default_factory=dict)
    lessons: dict[tuple[uuid.UUID, uuid.UUID, uuid.UUID, int, time, str], Lesson] = field(
        default_factory=dict
    )


@dataclass(frozen=True)
class _Person:
    role: str | None  # None: declared in the file with an invalid role, skip role checks
    user: User | None  # the existing account, None when this import creates it


_SHEET_STAGE: Final = {sheet.name: index * 2 for index, sheet in enumerate(SHEETS)}
_BUILDING_STAGE: Final = _SHEET_STAGE["rooms"] - 1


class _Cells:
    """Typed, normalized access to one row; records at most one error per cell."""

    def __init__(self, sheet: Sheet, row: Row, flagged: set[str], errors: list[RowError]):
        self.sheet = sheet
        self.row = row
        self.bad = set(flagged)  # columns with an error (the parser's ones included)
        self._flagged = flagged
        self._errors = errors

    @property
    def failed(self) -> bool:
        return bool(self.bad)

    def error(self, column: str, code: str) -> None:
        if column not in self.bad:
            self.bad.add(column)
            self._errors.append(RowError(self.sheet.name, self.row.number, column, code))

    def raw(self, column: str) -> str | None:
        """The cell text; None when the parser rejected the cell (already reported)."""
        if column in self._flagged:
            return None
        return self.row.values.get(column, "").strip()

    def _present(self, column: str) -> str | None:
        value = self.raw(column)
        if value is None:
            return None
        if not value:
            if self.sheet_column(column).required:
                self.error(column, "required")
            return None
        return value

    def sheet_column(self, column: str) -> Column:
        return next(c for c in self.sheet.columns if c.name == column)

    def _parsed[T](self, column: str, parse: Callable[[str], T | None], code: str) -> T | None:
        value = self._present(column)
        if value is None:
            return None
        parsed = parse(value)
        if parsed is None:
            self.error(column, code)
        return parsed

    def code(self, column: str) -> str | None:
        def parse(value: str) -> str | None:
            code = normalize_code(value)
            return code if valid_code(code) else None

        return self._parsed(column, parse, "invalid_code")

    def login(self, column: str) -> str | None:
        def parse(value: str) -> str | None:
            login = normalize_login(value)
            return login if accounts.valid_login(login) else None

        return self._parsed(column, parse, "invalid_login")

    def name(self, column: str) -> str | None:
        value = self._present(column)
        if value is None:
            return None
        name = squash(value)
        if len(name) > self.sheet_column(column).max_length:  # NFKC can lengthen text
            self.error(column, "too_long")
            return None
        return name

    def role(self, column: str) -> str | None:
        def parse(value: str) -> str | None:
            role = squash(value).lower()
            return role if role in STAFF_ROLES else None

        return self._parsed(column, parse, "invalid_role")

    def weekday(self, column: str) -> int | None:
        return self._parsed(column, parse_weekday, "invalid_weekday")

    def time_of_day(self, column: str) -> time | None:
        return self._parsed(column, parse_time, "invalid_time")

    def week_parity(self, column: str) -> str | None:
        value = self.raw(column)
        if value is None:
            return None
        parity = parse_week_parity(value)
        if parity is None:
            self.error(column, "invalid_week_parity")
        return parity

    def lesson_type(self, column: str) -> str | None:
        """None for an empty cell too: "the default for a new lesson, else unchanged"."""
        if not self.raw(column):
            return None
        return self._parsed(column, parse_lesson_type, "invalid_lesson_type")

    def date(self, column: str) -> date | None:
        return self._parsed(column, parse_date, "invalid_date")

    def year(self, column: str) -> int | None:
        return self._parsed(column, parse_year, "invalid_year")


class _Planner:
    """Walks the sheets in `spec.SHEETS` order. Every valid key is registered even when
    its row has other errors, so dependants do not get cascading `unknown_*` errors."""

    def __init__(self, parsed: ParsedFile, snap: _Snapshot) -> None:
        self.parsed = parsed
        self.snap = snap
        self.errors: list[RowError] = []
        self.counts: dict[str, Counts] = {}
        self.accounts: list[_NewAccount] = []
        self.writes: list[_Write] = []
        self.flagged: dict[tuple[str, int], set[str]] = {}
        for error in parsed.errors:
            if error.column is not None:
                self.flagged.setdefault((error.sheet, error.row), set()).add(error.column)
        # Natural key -> id: rows already stored, plus ids generated for rows this import
        # creates. Seeded from the database so a file without the parent sheet (a
        # students-only CSV) still resolves its references.
        self.term_ids = {code: row.id for code, row in snap.terms.items()}
        self.faculty_ids = {code: row.id for code, row in snap.faculties.items()}
        self.department_ids = {code: row.id for code, row in snap.departments.items()}
        self.group_ids = {code: row.id for code, row in snap.groups.items()}
        self.subject_ids = {code: row.id for code, row in snap.subjects.items()}
        self.building_ids: dict[str, uuid.UUID] = dict(snap.buildings)
        self.new_buildings: set[str] = set()
        self.room_ids: dict[tuple[str, str], uuid.UUID] = dict(snap.rooms)
        self.people: dict[str, _Person] = {}  # logins declared in the file
        self._seen: dict[str, set[Any]] = {}
        self._tally: dict[str, list[int]] = {}

    def run(self) -> _Plan:
        handlers: dict[str, Callable[[_Cells], None]] = {
            "terms": self._term,
            "faculties": self._faculty,
            "departments": self._department,
            "staff": self._staff,
            "groups": self._group,
            "subjects": self._subject,
            "students": self._student,
            "rooms": self._room,
            "lessons": self._lesson,
        }
        for sheet in SHEETS:
            rows = self.parsed.sheets.get(sheet.name)
            if rows is None:
                continue
            self._tally[sheet.name] = [0, 0, 0]
            for row in rows:
                flagged = self.flagged.get((sheet.name, row.number), set())
                handlers[sheet.name](_Cells(sheet, row, flagged, self.errors))
            created, updated, unchanged = self._tally[sheet.name]
            self.counts[sheet.name] = Counts(created, updated, unchanged)
        return _Plan(
            _sorted_errors([*self.parsed.errors, *self.errors]),
            self.counts,
            self.accounts,
            self.writes,
        )

    # helpers

    def _first(self, cells: _Cells, key: Any, column: str) -> bool:
        """False (and `duplicate_in_file`) when the key already appeared in this sheet."""
        seen = self._seen.setdefault(cells.sheet.name, set())
        if key in seen:
            cells.error(column, "duplicate_in_file")
            return False
        seen.add(key)
        return True

    def _count(self, sheet: str, outcome: int) -> None:
        self._tally[sheet][outcome] += 1

    def _write(
        self, sheet_or_stage: str | int, model: type[Base], target: Base | None, **values: Any
    ) -> None:
        stage = sheet_or_stage if isinstance(sheet_or_stage, int) else _SHEET_STAGE[sheet_or_stage]
        self.writes.append(_Write(stage, model, target, values))

    def _person(self, login: str) -> _Person | None:
        if login in self.people:
            return self.people[login]
        user = self.snap.users.get(login)
        return _Person(user.role, user) if user is not None else None

    @staticmethod
    def _user_ref(login: str, person: _Person) -> uuid.UUID | _Login:
        return person.user.id if person.user is not None else _Login(login)

    def _ref(
        self, cells: _Cells, column: str, ids: dict[str, uuid.UUID], unknown: str
    ) -> uuid.UUID | None:
        code = cells.code(column)
        if code is None:
            return None
        found = ids.get(code)
        if found is None:
            cells.error(column, unknown)
        return found

    def _update(self, sheet: str, target: Base, values: dict[str, Any]) -> bool:
        """Queue the values that really differ from `target`; True if any did."""
        changed = {k: v for k, v in values.items() if getattr(target, k) != v}
        if changed:
            self._write(sheet, type(target), target, **changed)
        return bool(changed)

    def _settle(self, sheet: str, created: bool, changed: bool) -> None:
        self._count(sheet, 0 if created else 1 if changed else 2)

    # sheets

    def _term(self, cells: _Cells) -> None:
        code, name = cells.code("code"), cells.name("name")
        starts_on, ends_on = cells.date("starts_on"), cells.date("ends_on")
        if starts_on is not None and ends_on is not None and ends_on <= starts_on:
            cells.error("ends_on", "invalid_date_range")
        if code is None or not self._first(cells, code, "code"):
            return
        existing = self.snap.terms.get(code)
        self.term_ids[code] = existing.id if existing else uuid.uuid4()
        if cells.failed:
            return
        values = {"name": name, "starts_on": starts_on, "ends_on": ends_on}
        if existing is None:
            self._write("terms", Term, None, id=self.term_ids[code], code=code, **values)
            self._settle("terms", True, False)
        else:
            self._settle("terms", False, self._update("terms", existing, values))

    def _faculty(self, cells: _Cells) -> None:
        code, name = cells.code("code"), cells.name("name")
        if code is None or not self._first(cells, code, "code"):
            return
        existing = self.snap.faculties.get(code)
        self.faculty_ids[code] = existing.id if existing else uuid.uuid4()
        if cells.failed:
            return
        if existing is None:
            self._write("faculties", Faculty, None, id=self.faculty_ids[code], code=code, name=name)
            self._settle("faculties", True, False)
        else:
            self._settle("faculties", False, self._update("faculties", existing, {"name": name}))

    def _department(self, cells: _Cells) -> None:
        code, name = cells.code("code"), cells.name("name")
        faculty_id = self._ref(cells, "faculty_code", self.faculty_ids, "unknown_faculty")
        if code is None or not self._first(cells, code, "code"):
            return
        existing = self.snap.departments.get(code)
        self.department_ids[code] = existing.id if existing else uuid.uuid4()
        if cells.failed:
            return
        values = {"name": name, "faculty_id": faculty_id}
        if existing is None:
            self._write(
                "departments", Department, None, id=self.department_ids[code], code=code, **values
            )
            self._settle("departments", True, False)
        else:
            self._settle("departments", False, self._update("departments", existing, values))

    def _staff(self, cells: _Cells) -> None:
        login, full_name, role = cells.login("login"), cells.name("full_name"), cells.role("role")
        faculty_raw, faculty_id = cells.raw("faculty_code"), None
        if role is not None and role != "dean_office" and faculty_raw:
            cells.error("faculty_code", "faculty_not_allowed")
        elif role == "dean_office" and faculty_raw == "":
            cells.error("faculty_code", "faculty_required")
        else:
            faculty_id = self._ref(cells, "faculty_code", self.faculty_ids, "unknown_faculty")
        if login is None or not self._first(cells, login, "login"):
            return
        existing = self.snap.users.get(login)
        if existing is not None and role is not None and existing.role != role:
            cells.error("role", "role_mismatch")
        self.people[login] = _Person(role, existing)
        if cells.failed or full_name is None or role is None:
            return
        if existing is None:
            self.accounts.append(_NewAccount(login, full_name, role))
            if faculty_id is not None:
                self._write(
                    "staff", FacultyStaff, None, faculty_id=faculty_id, user_id=_Login(login)
                )
            self._settle("staff", True, False)
            return
        changed = self._update_person(existing, full_name)
        if faculty_id is not None:
            link = self.snap.faculty_staff.get(existing.id)
            if link is None:
                self._write("staff", FacultyStaff, None, faculty_id=faculty_id, user_id=existing.id)
                changed = True
            else:
                changed = self._update("staff", link, {"faculty_id": faculty_id}) or changed
        self._settle("staff", False, changed)

    def _update_person(self, user: User, full_name: str) -> bool:
        if user.full_name == full_name:
            return False
        self._write("staff", User, user, full_name=full_name, updated_at=func.now())
        return True

    def _group(self, cells: _Cells) -> None:
        code = cells.code("code")
        department_id = self._ref(
            cells, "department_code", self.department_ids, "unknown_department"
        )
        curator = self._account(
            cells,
            "curator_login",
            "unknown_curator",
            lambda role: role == "curator",
            "not_a_curator",
        )
        admission_year = cells.year("admission_year")
        if code is None or not self._first(cells, code, "code"):
            return
        existing = self.snap.groups.get(code)
        self.group_ids[code] = existing.id if existing else uuid.uuid4()
        if cells.failed:
            return
        if existing is None:
            self._write(
                "groups",
                StudyGroup,
                None,
                id=self.group_ids[code],
                code=code,
                department_id=department_id,
                curator_id=curator,
                admission_year=admission_year,
            )
            self._settle("groups", True, False)
            return
        values: dict[str, Any] = {"department_id": department_id}
        if curator is not None:  # empty: keep the current curator
            values["curator_id"] = curator
        if admission_year is not None:  # empty: keep the known year
            values["admission_year"] = admission_year
        self._settle("groups", False, self._update("groups", existing, values))

    def _account(
        self,
        cells: _Cells,
        column: str,
        unknown: str,
        allowed: Callable[[str], bool],
        wrong_role: str,
    ) -> uuid.UUID | _Login | None:
        login = cells.login(column)
        if login is None:
            return None
        person = self._person(login)
        if person is None:
            cells.error(column, unknown)
            return None
        if person.role is not None and not allowed(person.role):
            cells.error(column, wrong_role)
        return self._user_ref(login, person)

    def _subject(self, cells: _Cells) -> None:
        code, name = cells.code("code"), cells.name("name")
        department_id = self._ref(
            cells, "department_code", self.department_ids, "unknown_department"
        )
        if code is None or not self._first(cells, code, "code"):
            return
        existing = self.snap.subjects.get(code)
        self.subject_ids[code] = existing.id if existing else uuid.uuid4()
        if cells.failed:
            return
        values = {"name": name, "department_id": department_id}
        if existing is None:
            self._write("subjects", Subject, None, id=self.subject_ids[code], code=code, **values)
            self._settle("subjects", True, False)
        else:
            self._settle("subjects", False, self._update("subjects", existing, values))

    def _student(self, cells: _Cells) -> None:
        login, full_name = cells.login("login"), cells.name("full_name")
        group_id = self._ref(cells, "group_code", self.group_ids, "unknown_group")
        if login is None:
            return
        if login in self.people:  # an earlier students row, or the staff sheet
            cells.error("login", "duplicate_in_file")
            return
        existing = self.snap.users.get(login)
        if existing is not None and existing.role not in STUDENT_ROLES:
            cells.error("login", "role_mismatch")
        self.people[login] = _Person(existing.role if existing else "student", existing)
        if cells.failed or full_name is None or group_id is None:
            return
        if existing is None:
            self.accounts.append(_NewAccount(login, full_name, "student"))
            self._write("students", GroupMember, None, group_id=group_id, student_id=_Login(login))
            self._settle("students", True, False)
            return
        changed = False
        if existing.full_name != full_name:
            self._write("students", User, existing, full_name=full_name, updated_at=func.now())
            changed = True
        membership = self.snap.memberships.get(existing.id)
        if membership is None:
            self._write("students", GroupMember, None, group_id=group_id, student_id=existing.id)
            changed = True
        else:
            changed = self._update("students", membership, {"group_id": group_id}) or changed
        self._settle("students", False, changed)

    def _room(self, cells: _Cells) -> None:
        building, name = cells.name("building"), cells.name("name")
        if building is None or name is None or not self._first(cells, (building, name), "name"):
            return
        if building not in self.building_ids:
            self.building_ids[building] = uuid.uuid4()
        key = (building, name)
        existing = key in self.room_ids
        if not existing:
            self.room_ids[key] = uuid.uuid4()
        if cells.failed:
            return
        if building not in self.snap.buildings and building not in self.new_buildings:
            self.new_buildings.add(building)
            self._write(
                _BUILDING_STAGE, Building, None, id=self.building_ids[building], name=building
            )
        if existing:
            self._settle("rooms", False, False)
        else:
            self._write(
                "rooms",
                Room,
                None,
                id=self.room_ids[key],
                building_id=self.building_ids[building],
                name=name,
            )
            self._settle("rooms", True, False)

    def _lesson_room(self, cells: _Cells) -> tuple[bool, uuid.UUID | None]:
        """(given, room id). Building and room are both filled or both empty."""
        building_raw, room_raw = cells.raw("building"), cells.raw("room")
        if building_raw is None or room_raw is None:
            return False, None
        if bool(building_raw) != bool(room_raw):
            cells.error("room" if building_raw else "building", "room_incomplete")
            return False, None
        if not building_raw:
            return False, None
        building, room = cells.name("building"), cells.name("room")
        if building is None or room is None:
            return False, None
        room_id = self.room_ids.get((building, room))
        if room_id is None:
            cells.error("room", "unknown_room")
        return True, room_id

    def _lesson(self, cells: _Cells) -> None:
        term_code = cells.code("term_code")
        term_id = self.term_ids.get(term_code) if term_code else None
        if term_code and term_id is None:
            cells.error("term_code", "unknown_term")
        group_code, subject_code = cells.code("group_code"), cells.code("subject_code")
        group_id = self.group_ids.get(group_code) if group_code else None
        if group_code and group_id is None:
            cells.error("group_code", "unknown_group")
        subject_id = self.subject_ids.get(subject_code) if subject_code else None
        if subject_code and subject_id is None:
            cells.error("subject_code", "unknown_subject")
        teacher = self._account(
            cells,
            "teacher_login",
            "unknown_teacher",
            lambda role: _is_role_at_least(role, "teacher"),
            "not_a_teacher",
        )
        weekday = cells.weekday("weekday")
        starts_at, ends_at = cells.time_of_day("starts_at"), cells.time_of_day("ends_at")
        if starts_at is not None and ends_at is not None and ends_at <= starts_at:
            cells.error("ends_at", "invalid_time_range")
        parity = cells.week_parity("week_parity")
        lesson_type = cells.lesson_type("type")
        room_given, room_id = self._lesson_room(cells)
        # The type is not in the key: one class of a subject per group and slot.
        key = (term_code, group_code, subject_code, weekday, starts_at, parity)
        if None in key or not self._first(cells, key, "group_code"):
            return
        if cells.failed or group_id is None or subject_id is None or teacher is None:
            return
        if term_id is None or weekday is None or starts_at is None or parity is None:
            return  # unreachable: all four are in the key or reported above
        existing = self.snap.lessons.get(
            (term_id, group_id, subject_id, weekday, starts_at, parity)
        )
        if existing is None:
            self._write(
                "lessons",
                Lesson,
                None,
                id=uuid.uuid4(),
                term_id=term_id,
                group_id=group_id,
                subject_id=subject_id,
                teacher_id=teacher,
                room_id=room_id,
                weekday=weekday,
                starts_at=starts_at,
                ends_at=ends_at,
                week_parity=parity,
                lesson_type=lesson_type or DEFAULT_LESSON_TYPE,
            )
            self._settle("lessons", True, False)
            return
        values: dict[str, Any] = {"teacher_id": teacher, "ends_at": ends_at}
        if room_given:  # empty: keep the current room
            values["room_id"] = room_id
        if lesson_type is not None:  # empty: keep the current type
            values["lesson_type"] = lesson_type
        self._settle("lessons", False, self._update("lessons", existing, values))


def _sorted_errors(errors: Iterable[RowError]) -> list[RowError]:
    sheet_order = {sheet.name: i for i, sheet in enumerate(SHEETS)}

    def key(error: RowError) -> tuple[int, int, int]:
        sheet = SHEETS_BY_NAME.get(error.sheet)
        columns = sheet.column_names if sheet else ()
        column = columns.index(error.column) + 1 if error.column in columns else 0
        return sheet_order.get(error.sheet, len(sheet_order)), error.row, column

    return sorted(dict.fromkeys(errors), key=key)


# --- reading the current state ------------------------------------------------------


def _column_values(
    parsed: ParsedFile, refs: Sequence[tuple[str, str]], normalize: Callable[[str], str]
) -> set[str]:
    found: set[str] = set()
    for sheet, column in refs:
        for row in parsed.sheets.get(sheet, ()):
            value = row.values.get(column, "").strip()
            if value:
                found.add(normalize(value))
    return found


async def _fetch[T](
    db: AsyncSession, values: Iterable[Any], query: Callable[[list[Any]], Select[T]]
) -> list[T]:
    rows: list[T] = []
    for chunk in _chunks(values):
        rows.extend((await db.execute(query(chunk))).scalars())
    return rows


async def _snapshot(db: AsyncSession, parsed: ParsedFile) -> _Snapshot:
    """A handful of bulk reads, limited to the keys the file mentions."""
    snap = _Snapshot()

    def codes(*refs: tuple[str, str]) -> set[str]:
        return _column_values(parsed, refs, normalize_code)

    term_codes = codes(("terms", "code"), ("lessons", "term_code"))
    for term in await _fetch(db, term_codes, lambda c: select(Term).where(Term.code.in_(c))):
        snap.terms[term.code] = term
    faculty_codes = codes(
        ("faculties", "code"), ("departments", "faculty_code"), ("staff", "faculty_code")
    )
    for faculty in await _fetch(
        db, faculty_codes, lambda c: select(Faculty).where(Faculty.code.in_(c))
    ):
        snap.faculties[faculty.code] = faculty
    department_codes = codes(
        ("departments", "code"), ("groups", "department_code"), ("subjects", "department_code")
    )
    for department in await _fetch(
        db, department_codes, lambda c: select(Department).where(Department.code.in_(c))
    ):
        snap.departments[department.code] = department
    logins = _column_values(
        parsed,
        (
            ("staff", "login"),
            ("students", "login"),
            ("groups", "curator_login"),
            ("lessons", "teacher_login"),
        ),
        normalize_login,
    )
    for user in await _fetch(db, logins, lambda c: select(User).where(User.login.in_(c))):
        snap.users[user.login] = user
    user_ids = [user.id for user in snap.users.values()]
    for link in await _fetch(
        db, user_ids, lambda c: select(FacultyStaff).where(FacultyStaff.user_id.in_(c))
    ):
        snap.faculty_staff[link.user_id] = link
    for member in await _fetch(
        db, user_ids, lambda c: select(GroupMember).where(GroupMember.student_id.in_(c))
    ):
        snap.memberships[member.student_id] = member
    group_codes = codes(("groups", "code"), ("students", "group_code"), ("lessons", "group_code"))
    for group in await _fetch(
        db, group_codes, lambda c: select(StudyGroup).where(StudyGroup.code.in_(c))
    ):
        snap.groups[group.code] = group
    subject_codes = codes(("subjects", "code"), ("lessons", "subject_code"))
    for subject in await _fetch(
        db, subject_codes, lambda c: select(Subject).where(Subject.code.in_(c))
    ):
        snap.subjects[subject.code] = subject
    building_names = _column_values(
        parsed, (("rooms", "building"), ("lessons", "building")), squash
    )
    for building in await _fetch(
        db, building_names, lambda c: select(Building).where(Building.name.in_(c))
    ):
        snap.buildings[building.name] = building.id
    names_by_building = {building_id: name for name, building_id in snap.buildings.items()}
    for room in await _fetch(
        db, snap.buildings.values(), lambda c: select(Room).where(Room.building_id.in_(c))
    ):
        snap.rooms[(names_by_building[room.building_id], room.name)] = room.id
    lesson_groups = [
        snap.groups[c].id for c in codes(("lessons", "group_code")) if c in snap.groups
    ]
    for lesson in await _fetch(
        db, lesson_groups, lambda c: select(Lesson).where(Lesson.group_id.in_(c))
    ):
        key = (
            lesson.term_id,
            lesson.group_id,
            lesson.subject_id,
            lesson.weekday,
            lesson.starts_at,
            lesson.week_parity,
        )
        snap.lessons[key] = lesson
    return snap


async def _plan(db: AsyncSession, parsed: ParsedFile) -> _Plan:
    """The single planning function: validate, resolve references, diff. Read-only."""
    return _Planner(parsed, await _snapshot(db, parsed)).run()


# --- public API -----------------------------------------------------------------------


async def preview(db: AsyncSession, parsed: ParsedFile) -> Preview:
    """What `apply` would do with this file right now. Writes nothing."""
    return (await _plan(db, parsed)).preview


def _password_batch(count: int) -> list[tuple[str, str]]:
    return [accounts.new_temporary_password() for _ in range(count)]


async def _temporary_passwords(count: int) -> list[tuple[str, str]]:
    """`count` (password, Argon2id hash) pairs, hashed in at most HASH_THREADS threads."""
    shares = [count // HASH_THREADS + (i < count % HASH_THREADS) for i in range(HASH_THREADS)]
    batches = await asyncio.gather(
        *(asyncio.to_thread(_password_batch, share) for share in shares if share)
    )
    return [pair for batch in batches for pair in batch]


def _is_conflict(exc: IntegrityError) -> bool:
    state = getattr(exc.orig, "sqlstate", None) or getattr(exc.orig, "pgcode", None)
    return state in (_UNIQUE_VIOLATION, _FOREIGN_KEY_VIOLATION)


async def apply(
    db: AsyncSession,
    parsed: ParsedFile,
    *,
    actor: Principal,
    client: ClientInfo | None,
    file_name: str | None,
) -> Applied:
    """Apply the file in the caller's transaction (never commits or rolls back).

    Raises `ImportRejected` before any write if the file has row errors, and
    `ApiError(409, "import_conflict")` if a concurrent change collides with it.
    """
    if actor.is_platform:
        raise ApiError(403, "forbidden", "Not allowed")
    await db.execute(_LOCK_SQL)  # two imports of one university never interleave
    plan = await _plan(db, parsed)
    if plan.errors:
        raise ImportRejected(plan.preview)
    passwords = await _temporary_passwords(len(plan.accounts))

    record = StructureImport(
        id=uuid.uuid4(),
        actor_id=actor.account_id,
        file_name=clean_file_name(file_name),
        file_format=parsed.format,
        file_sha256=parsed.sha256,
        counts={sheet: asdict(counts) for sheet, counts in plan.counts.items()},
        ip=client.ip[:45] if client and client.ip else None,
        user_agent=client.user_agent[:300] if client and client.user_agent else None,
    )
    db.add(record)
    try:
        await db.flush()
        credentials, user_ids = await _issue_accounts(db, plan, passwords, actor, client, record.id)
        await _write(db, plan.writes, user_ids)
    except IntegrityError as exc:
        if _is_conflict(exc):
            raise import_conflict() from exc
        raise
    except ApiError as exc:
        if exc.code == accounts.LOGIN_TAKEN.code:
            raise import_conflict() from exc
        raise
    return Applied(import_id=record.id, counts=plan.counts, credentials=credentials)


async def _issue_accounts(
    db: AsyncSession,
    plan: _Plan,
    passwords: list[tuple[str, str]],
    actor: Principal,
    client: ClientInfo | None,
    import_id: uuid.UUID,
) -> tuple[list[IssuedCredential], dict[str, uuid.UUID]]:
    credentials: list[IssuedCredential] = []
    user_ids: dict[str, uuid.UUID] = {}
    for account, (temporary, password_hash) in zip(plan.accounts, passwords, strict=True):
        user = await accounts.issue_account(
            db,
            login=account.login,
            role=account.role,
            password_hash=password_hash,
            actor_id=actor.account_id,
            client=client,
            full_name=account.full_name,
            import_id=str(import_id),
        )
        user_ids[account.login] = user.id
        credentials.append(
            IssuedCredential(account.login, account.full_name, account.role, temporary)
        )
    return credentials, user_ids


async def _write(db: AsyncSession, writes: list[_Write], user_ids: dict[str, uuid.UUID]) -> None:
    """Inserts and updates, flushed stage by stage (sheet order)."""
    stage: int | None = None
    for item in sorted(writes, key=lambda w: w.stage):
        if item.stage != stage:
            await db.flush()
            stage = item.stage
        values = {
            k: user_ids[v.login] if isinstance(v, _Login) else v for k, v in item.values.items()
        }
        if item.target is None:
            db.add(item.model(**values))
        else:
            for column, value in values.items():
                setattr(item.target, column, value)
    await db.flush()
