"""The import template (B2): sheets, columns, limits and the stable error codes.

One XLSX workbook holds any subset of the sheets below; a CSV file holds exactly one
sheet (the caller names it). Sheet and column names are fixed English keys: they are a
machine contract, and the translated hints live in the clients.

Rows refer to each other by natural keys (codes, logins, names), never by database ids,
so the same file can be imported again and changes nothing the second time.
"""

from dataclasses import dataclass, field
from typing import Final, Literal

from app.auth.accounts import FULL_NAME_MAX
from app.structure.models import CODE_MAX, NAME_MAX

FileFormat = Literal["xlsx", "csv"]

LOGIN_MAX: Final = 64
DATE_MAX: Final = 19  # a date cell arrives as 2026-09-01T00:00:00
LESSON_TYPE_MAX: Final = 16
MAX_COLUMNS: Final = 16  # widest sheet has 11; anything wider is not our template
MAX_SHEETS: Final = 16
# XLSX is a zip archive: bounds checked before anything is decompressed.
MAX_ZIP_ENTRIES: Final = 200
MAX_UNCOMPRESSED_BYTES: Final = 30 * 1024 * 1024

# A cell starting with one of these could run as a formula when the data is opened in
# a spreadsheet later (CSV injection); we store plain text only and reject them.
FORMULA_PREFIXES: Final = ("=", "+", "-", "@", "\t", "\r")

# Roles the import may issue. Students come from the `students` sheet; the group leader
# is appointed by the curator, the university admin only by the platform.
STAFF_ROLES: Final = ("teacher", "curator", "dean_office", "rectorate")


@dataclass(frozen=True)
class Column:
    name: str
    required: bool = True
    max_length: int = NAME_MAX


@dataclass(frozen=True)
class Sheet:
    name: str
    columns: tuple[Column, ...]

    @property
    def column_names(self) -> tuple[str, ...]:
        return tuple(c.name for c in self.columns)

    @property
    def required_columns(self) -> tuple[str, ...]:
        return tuple(c.name for c in self.columns if c.required)


def _code(name: str, *, required: bool = True) -> Column:
    return Column(name, required, CODE_MAX)


def _login(name: str, *, required: bool = True) -> Column:
    return Column(name, required, LOGIN_MAX)


# In processing order: a sheet may refer to rows of the sheets above it (in the same
# file or already in the database).
SHEETS: Final[tuple[Sheet, ...]] = (
    Sheet(
        "terms",
        (
            _code("code"),
            Column("name"),
            # YYYY-MM-DD, DD.MM.YYYY or a date cell. Both days belong to the term; week 1
            # is the Monday-to-Sunday week that contains `starts_on`.
            Column("starts_on", max_length=DATE_MAX),
            Column("ends_on", max_length=DATE_MAX),
        ),
    ),
    Sheet("faculties", (_code("code"), Column("name"))),
    Sheet("departments", (_code("code"), Column("name"), _code("faculty_code"))),
    Sheet(
        "staff",
        (
            _login("login"),
            Column("full_name", max_length=FULL_NAME_MAX),
            Column("role", max_length=CODE_MAX),  # one of STAFF_ROLES
            _code("faculty_code", required=False),  # required for dean_office, else empty
        ),
    ),
    Sheet(
        "groups",
        (
            _code("code"),
            _code("department_code"),
            _login("curator_login", required=False),
            # The year of the September the group started in; the course is counted from it.
            # Empty: not known for a new group, unchanged otherwise.
            Column("admission_year", required=False, max_length=4),
        ),
    ),
    Sheet("subjects", (_code("code"), Column("name"), _code("department_code"))),
    Sheet(
        "students",
        (_login("login"), Column("full_name", max_length=FULL_NAME_MAX), _code("group_code")),
    ),
    Sheet("rooms", (Column("building"), _code("name"))),
    Sheet(
        "lessons",
        (
            _code("term_code"),  # the timetable of each term is loaded separately
            _code("group_code"),
            _code("subject_code"),
            _login("teacher_login"),
            Column("weekday", max_length=1),  # 1 = Monday ... 7 = Sunday
            Column("starts_at", max_length=8),  # HH:MM, 24-hour
            Column("ends_at", max_length=8),
            Column("week_parity", required=False, max_length=4),  # all (default) | odd | even
            # lecture | practice | lab. Empty: lecture for a new lesson, unchanged otherwise.
            Column("type", required=False, max_length=LESSON_TYPE_MAX),
            Column("building", required=False),  # building and room: both or neither
            _code("room", required=False),
        ),
    ),
)
SHEETS_BY_NAME: Final = {sheet.name: sheet for sheet in SHEETS}


@dataclass(frozen=True)
class Row:
    """One data row. `number` is the row number the admin sees in the file (the header
    is row 1, the first data row is 2). `values` has every column of the sheet; cells
    are stripped text, `""` when empty. Fully empty rows are skipped by the parser."""

    number: int
    values: dict[str, str]


@dataclass(frozen=True)
class RowError:
    sheet: str
    row: int
    column: str | None
    code: str  # one of ROW_ERROR_CODES


@dataclass
class ParsedFile:
    format: FileFormat
    sha256: str  # of the uploaded bytes
    sheets: dict[str, list[Row]]  # only the sheets present in the file
    # Cell problems the parser already knows: `formula_not_allowed`, `too_long`.
    errors: list[RowError] = field(default_factory=list)


# Problems of the whole file: answered as ApiError(status, code, message), nothing parsed.
FILE_ERROR_CODES: Final = {
    "file_too_large": 413,
    "unsupported_file_type": 415,  # not xlsx/csv by content type or by content
    "invalid_file": 422,  # broken archive/workbook, not UTF-8, archive too big when unpacked
    "macros_not_allowed": 422,  # xlsm / vbaProject inside
    "empty_file": 422,  # no data rows at all
    "unknown_sheet": 422,  # sheet name not in the template (or CSV `sheet` missing/unknown)
    "duplicate_sheet": 422,
    "missing_columns": 422,  # a required column header is absent
    "unknown_columns": 422,  # a header that is not in the template
    "too_many_rows": 422,
    "too_many_columns": 422,
}

# Problems of one row: collected and returned in the preview, the import is not applied.
ROW_ERROR_CODES: Final = frozenset(
    {
        "required",
        "too_long",
        "formula_not_allowed",
        "invalid_code",
        "invalid_login",
        "invalid_role",
        "invalid_weekday",
        "invalid_time",
        "invalid_time_range",
        "invalid_week_parity",
        "invalid_lesson_type",
        "invalid_date",
        "invalid_date_range",  # ends_on is not after starts_on
        "invalid_year",
        "unknown_term",
        "duplicate_in_file",
        "unknown_faculty",
        "unknown_department",
        "unknown_group",
        "unknown_subject",
        "unknown_teacher",
        "unknown_curator",
        "unknown_room",
        "not_a_teacher",  # the account exists but its role is below teacher
        "not_a_curator",  # the account exists but its role is not curator
        "role_mismatch",  # the login exists with another role: roles change only via /admin/users
        "faculty_required",  # dean_office without faculty_code
        "faculty_not_allowed",  # faculty_code on a role that has no faculty scope
        "room_incomplete",  # building without room or room without building
    }
)
