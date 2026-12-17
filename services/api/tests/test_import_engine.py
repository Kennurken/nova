"""The structure import engine (B2) on a real Postgres, under RLS as the app role.

Every name, login and code here is invented.
"""

import asyncio
import copy
import hashlib
import uuid
from datetime import time
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.deps import Principal
from app.auth.realm import ClientInfo, transaction
from app.errors import ApiError
from app.security.passwords import verify_password
from app.structure.imports import engine
from app.structure.imports.engine import (
    ENGINE_ERROR_CODES,
    Applied,
    Counts,
    ImportRejected,
    Preview,
    apply,
    clean_file_name,
    normalize_code,
    parse_time,
    parse_week_parity,
    parse_weekday,
    preview,
    valid_code,
)
from app.structure.imports.spec import (
    ROW_ERROR_CODES,
    SHEETS_BY_NAME,
    ParsedFile,
    Row,
    RowError,
)
from tests.auth_helpers import make_user
from tests.conftest import Tenants
from tests.structure_helpers import insert, set_tenant

Sheets = dict[str, list[dict[str, str]]]
CLIENT = ClientInfo(ip="203.0.113.7", user_agent="pytest-import-engine")
TABLES = (
    "terms",
    "faculties",
    "departments",
    "faculty_staff",
    "study_groups",
    "group_members",
    "subjects",
    "buildings",
    "rooms",
    "lessons",
    "users",
    "auth_events",
    "structure_imports",
)


# --- helpers -------------------------------------------------------------------------


def parsed_file(sheets: Sheets, *, errors: list[RowError] | None = None) -> ParsedFile:
    """Rows numbered from 2 (row 1 is the header); missing optional cells are ""."""
    rows = {
        name: [
            Row(index + 2, {c: values.get(c, "") for c in SHEETS_BY_NAME[name].column_names})
            for index, values in enumerate(sheet_rows)
        ]
        for name, sheet_rows in sheets.items()
    }
    digest = hashlib.sha256(repr(sorted(sheets.items())).encode()).hexdigest()
    return ParsedFile(format="xlsx", sha256=digest, sheets=rows, errors=errors or [])


def full_file() -> Sheets:
    return {
        "terms": [
            {
                "code": "AUT-26",
                "name": "Autumn 2026",
                "starts_on": "2026-09-01",
                "ends_on": "2026-12-25",
            }
        ],
        "faculties": [{"code": "FIT", "name": "Faculty of Imaginary Technology"}],
        "departments": [
            {"code": "CS", "name": "Department of Pretend Computing", "faculty_code": "FIT"}
        ],
        "staff": [
            {"login": "t.zorbin", "full_name": "Tobias Zorbin", "role": "teacher"},
            {"login": "c.mirelle", "full_name": "Cora Mirelle", "role": "curator"},
            {
                "login": "d.quandt",
                "full_name": "Dara Quandt",
                "role": "dean_office",
                "faculty_code": "FIT",
            },
            {"login": "r.oxley", "full_name": "Rufus Oxley", "role": "rectorate"},
        ],
        "groups": [
            {
                "code": "CS-21",
                "department_code": "CS",
                "curator_login": "c.mirelle",
                "admission_year": "2025",
            },
            {"code": "CS-22", "department_code": "CS"},
        ],
        "subjects": [{"code": "PROG", "name": "Programming of Dreams", "department_code": "CS"}],
        "students": [
            {"login": "s.alpha", "full_name": "Alma Alpha", "group_code": "CS-21"},
            {"login": "s.beta", "full_name": "Bram Beta", "group_code": "CS-22"},
        ],
        "rooms": [
            {"building": "Main A", "name": "101"},
            {"building": "Tower of Nowhere", "name": "7B"},
        ],
        "lessons": [
            {
                "term_code": "AUT-26",
                "group_code": "CS-21",
                "subject_code": "PROG",
                "teacher_login": "t.zorbin",
                "weekday": "1",
                "starts_at": "9:00",
                "ends_at": "10:30",
                "building": "Main A",
                "room": "101",
            },
            {
                "term_code": "AUT-26",
                "group_code": "CS-22",
                "subject_code": "PROG",
                "teacher_login": "t.zorbin",
                "weekday": "3",
                "starts_at": "11:00",
                "ends_at": "12:20:00",
                "week_parity": "Odd",
            },
        ],
    }


FULL_COUNTS = {
    "terms": Counts(1, 0, 0),
    "faculties": Counts(1, 0, 0),
    "departments": Counts(1, 0, 0),
    "staff": Counts(4, 0, 0),
    "groups": Counts(2, 0, 0),
    "subjects": Counts(1, 0, 0),
    "students": Counts(2, 0, 0),
    "rooms": Counts(2, 0, 0),  # building "Main A" exists (fixture), its room 101 does not
    "lessons": Counts(2, 0, 0),
}


def unchanged(counts: dict[str, Counts]) -> dict[str, Counts]:
    return {sheet: Counts(0, 0, c.created + c.updated + c.unchanged) for sheet, c in counts.items()}


async def admin_of(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, university_id: uuid.UUID
) -> Principal:
    account = await make_user(app_engine, owner_engine, university_id, "university_admin")
    return Principal(
        kind="user",
        account_id=account.id,
        session_id=uuid.uuid4(),
        university_id=university_id,
        role="university_admin",
        login=account.login,
    )


async def run_apply(
    university_id: uuid.UUID,
    parsed: ParsedFile,
    actor: Principal,
    file_name: str | None = "structure.xlsx",
) -> Applied:
    async with transaction(university_id) as db:
        return await apply(db, parsed, actor=actor, client=CLIENT, file_name=file_name)


async def run_preview(university_id: uuid.UUID, parsed: ParsedFile) -> Preview:
    async with transaction(university_id) as db:
        return await preview(db, parsed)


async def rows(university_id: uuid.UUID, sql: str, **params: Any) -> list[Any]:
    async with transaction(university_id) as db:
        return list((await db.execute(text(sql), params)).all())


async def scalar(university_id: uuid.UUID, sql: str, **params: Any) -> Any:
    async with transaction(university_id) as db:
        return (await db.execute(text(sql), params)).scalar_one_or_none()


async def table_counts(university_id: uuid.UUID) -> dict[str, int]:
    async with transaction(university_id) as db:
        return {
            table: (await db.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one()
            for table in TABLES
        }


async def accounts_state(university_id: uuid.UUID) -> dict[str, tuple[Any, ...]]:
    found = await rows(
        university_id,
        "SELECT login, role, password_hash, is_active, must_change_password FROM users",
    )
    return {r[0]: tuple(r[1:]) for r in found}


# --- normalization -------------------------------------------------------------------


def test_normalize_and_validate_codes() -> None:
    assert normalize_code("  ис-21 ") == "ИС-21"
    assert normalize_code("\uff23\uff33\u00a0  101") == "CS 101"  # NFKC: full-width, NBSP
    assert normalize_code("әлем/ұ.1_a") == "ӘЛЕМ/Ұ.1_A"
    for good in ("ИС-21", "CS-21", "7B", "A" * 32, "MATH 1.2/B"):
        assert valid_code(good), good
    for bad in ("", "-CS", "_X", "CS#1", "A" * 33, "CS\n1", "CS,1"):
        assert not valid_code(bad), bad


def test_parse_time_weekday_and_parity() -> None:
    assert parse_time("9:05") == time(9, 5)
    assert parse_time("09:05") == time(9, 5)
    assert parse_time("23:59:00") == time(23, 59)
    for bad in ("24:00", "12:60", "12:30:15", "12", "1230", "12:3", "-1:00", "noon"):
        assert parse_time(bad) is None, bad
    assert [parse_weekday(v) for v in ("1", "7", "0", "8", "x", "1.0")] == [
        1,
        7,
        None,
        None,
        None,
        None,
    ]
    assert [parse_week_parity(v) for v in ("", "ODD", " even ", "weekly")] == [
        "all",
        "odd",
        "even",
        None,
    ]


def test_clean_file_name() -> None:
    assert clean_file_name("C:\\fakepath\\evil\x00\u202ename.xlsx") == "evilname.xlsx"
    assert clean_file_name("../../etc/passwd") == "passwd"
    assert clean_file_name("a\nb.csv") == "ab.csv"
    assert clean_file_name("x" * 300 + ".csv") == "x" * 255
    assert clean_file_name(None) is None
    assert clean_file_name("dir/") is None


# --- happy path and idempotency ------------------------------------------------------


async def test_happy_path_with_every_sheet(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    applied = await run_apply(u, parsed_file(full_file()), actor, "C:\\fakepath\\plan.xlsx")

    assert applied.counts == FULL_COUNTS
    issued = {c.login: c for c in applied.credentials}
    assert set(issued) == {"t.zorbin", "c.mirelle", "d.quandt", "r.oxley", "s.alpha", "s.beta"}
    assert issued["d.quandt"].role == "dean_office"
    assert issued["s.alpha"].role == "student"
    assert issued["s.alpha"].full_name == "Alma Alpha"
    assert all(c.temporary_password not in repr(applied) for c in applied.credentials)

    users = {
        r[0]: r
        for r in await rows(
            u, "SELECT login, role, full_name, password_hash, must_change_password FROM users"
        )
    }
    for login, credential in issued.items():
        _, role, full_name, password_hash, must_change = users[login]
        assert (role, full_name, must_change) == (credential.role, credential.full_name, True)
        assert verify_password(password_hash, credential.temporary_password)

    links = await rows(
        u,
        "SELECT g.code, d.code, f.code, c.login FROM study_groups g"
        " JOIN departments d ON d.id = g.department_id JOIN faculties f ON f.id = d.faculty_id"
        " LEFT JOIN users c ON c.id = g.curator_id ORDER BY g.code",
    )
    assert links == [("CS-21", "CS", "FIT", "c.mirelle"), ("CS-22", "CS", "FIT", None)]
    assert await rows(
        u,
        "SELECT u.login, f.code FROM faculty_staff s JOIN users u ON u.id = s.user_id"
        " JOIN faculties f ON f.id = s.faculty_id",
    ) == [("d.quandt", "FIT")]
    assert await rows(
        u,
        "SELECT u.login, g.code FROM group_members m JOIN users u ON u.id = m.student_id"
        " JOIN study_groups g ON g.id = m.group_id ORDER BY u.login",
    ) == [("s.alpha", "CS-21"), ("s.beta", "CS-22")]
    assert await rows(
        u, "SELECT b.name, r.name FROM rooms r JOIN buildings b ON b.id = r.building_id ORDER BY 1"
    ) == [("Main A", "101"), ("Tower of Nowhere", "7B")]
    lessons = await rows(
        u,
        "SELECT g.code, s.code, t.login, l.weekday, l.starts_at, l.ends_at, l.week_parity,"
        " r.name FROM lessons l JOIN study_groups g ON g.id = l.group_id"
        " JOIN subjects s ON s.id = l.subject_id JOIN users t ON t.id = l.teacher_id"
        " LEFT JOIN rooms r ON r.id = l.room_id ORDER BY g.code",
    )
    assert lessons == [
        ("CS-21", "PROG", "t.zorbin", 1, time(9, 0), time(10, 30), "all", "101"),
        ("CS-22", "PROG", "t.zorbin", 3, time(11, 0), time(12, 20), "odd", None),
    ]

    imports = await rows(
        u,
        "SELECT id, actor_id, file_name, file_format, file_sha256, counts, ip, user_agent"
        " FROM structure_imports",
    )
    assert len(imports) == 1
    record = imports[0]
    assert record[0] == applied.import_id
    assert record[1:5] == (actor.account_id, "plan.xlsx", "xlsx", parsed_file(full_file()).sha256)
    assert record[5]["staff"] == {"created": 4, "updated": 0, "unchanged": 0}
    assert record[6:] == (CLIENT.ip, CLIENT.user_agent)

    events = await rows(
        u,
        "SELECT u.login, e.actor_id, e.details FROM auth_events e"
        " JOIN users u ON u.id = e.subject_id WHERE e.event = 'account_created'",
    )
    assert {e[0] for e in events} == set(issued)
    assert len(events) == len(issued)
    for _, actor_id, details in events:
        assert actor_id == actor.account_id
        assert details["import_id"] == str(applied.import_id)
        assert "password" not in str(details)


async def test_same_file_twice_changes_nothing(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    parsed = parsed_file(full_file())
    first = await run_apply(u, parsed, actor)
    before = await accounts_state(u)
    tables = await table_counts(u)

    second = await run_apply(u, parsed, actor)

    assert second.counts == unchanged(FULL_COUNTS)
    assert second.credentials == []
    assert second.import_id != first.import_id
    assert await accounts_state(u) == before
    after = await table_counts(u)
    assert after == {**tables, "structure_imports": tables["structure_imports"] + 1}
    assert await scalar(u, "SELECT count(*) FROM auth_events WHERE event = 'account_created'") == 6


async def test_preview_writes_nothing_and_matches_apply(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    parsed = parsed_file(full_file())
    tables = await table_counts(u)

    planned = await run_preview(u, parsed)

    assert await table_counts(u) == tables
    assert planned.errors == []
    assert planned.new_accounts == 6
    applied = await run_apply(u, parsed, actor)
    assert applied.counts == planned.counts
    assert len(applied.credentials) == planned.new_accounts
    assert await run_preview(u, parsed) == Preview([], unchanged(FULL_COUNTS), 0)


# --- updates and "never clears" ------------------------------------------------------


async def test_updates_change_only_what_differs(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    await run_apply(u, parsed_file(full_file()), actor)
    before = await accounts_state(u)

    changed = full_file()
    changed["faculties"][0]["name"] = "Faculty of Imaginary  Technology, Renamed"
    changed["faculties"].append({"code": "FEB", "name": "Faculty of Elaborate Bubbles"})
    changed["departments"][0]["faculty_code"] = "feb"
    changed["staff"] += [
        {"login": "c.newcur", "full_name": "Nils Newcur", "role": "curator"},
        {"login": "t.second", "full_name": "Tess Second", "role": "teacher"},
    ]
    changed["staff"][2]["faculty_code"] = "FEB"  # the dean moves with the department
    changed["groups"][1]["curator_login"] = "C.NewCur"
    changed["students"][0]["group_code"] = "CS-22"
    changed["students"][1]["full_name"] = "Bram  Beta-Renamed"
    lesson = changed["lessons"][0]
    lesson.update(teacher_login="t.second", ends_at="10:45", building="Tower of Nowhere", room="7B")

    applied = await run_apply(u, parsed_file(changed), actor)

    assert applied.counts == {
        "terms": Counts(0, 0, 1),
        "faculties": Counts(1, 1, 0),
        "departments": Counts(0, 1, 0),
        "staff": Counts(2, 1, 3),
        "groups": Counts(0, 1, 1),
        "subjects": Counts(0, 0, 1),
        "students": Counts(0, 2, 0),
        "rooms": Counts(0, 0, 2),
        "lessons": Counts(0, 1, 1),
    }
    assert {c.login for c in applied.credentials} == {"c.newcur", "t.second"}
    assert await rows(u, "SELECT code, name FROM faculties ORDER BY code") == [
        ("FEB", "Faculty of Elaborate Bubbles"),
        ("FIT", "Faculty of Imaginary Technology, Renamed"),
    ]
    assert await rows(
        u, "SELECT d.code, f.code FROM departments d JOIN faculties f ON f.id = d.faculty_id"
    ) == [("CS", "FEB")]
    assert await rows(
        u,
        "SELECT u.login, f.code FROM faculty_staff s JOIN users u ON u.id = s.user_id"
        " JOIN faculties f ON f.id = s.faculty_id",
    ) == [("d.quandt", "FEB")]
    assert await rows(
        u,
        "SELECT g.code, c.login FROM study_groups g LEFT JOIN users c ON c.id = g.curator_id"
        " ORDER BY g.code",
    ) == [("CS-21", "c.mirelle"), ("CS-22", "c.newcur")]
    assert await rows(
        u,
        "SELECT u.login, u.full_name, g.code FROM group_members m"
        " JOIN users u ON u.id = m.student_id JOIN study_groups g ON g.id = m.group_id"
        " ORDER BY u.login",
    ) == [("s.alpha", "Alma Alpha", "CS-22"), ("s.beta", "Bram Beta-Renamed", "CS-22")]
    assert await rows(
        u,
        "SELECT g.code, t.login, l.ends_at, b.name, r.name FROM lessons l"
        " JOIN study_groups g ON g.id = l.group_id JOIN users t ON t.id = l.teacher_id"
        " LEFT JOIN rooms r ON r.id = l.room_id LEFT JOIN buildings b ON b.id = r.building_id"
        " ORDER BY g.code",
    ) == [
        ("CS-21", "t.second", time(10, 45), "Tower of Nowhere", "7B"),
        ("CS-22", "t.zorbin", time(12, 20), None, None),
    ]
    after = await accounts_state(u)
    assert {login: after[login] for login in before} == before  # no hash, role, flag changed
    assert await run_preview(u, parsed_file(changed)) == Preview([], unchanged(applied.counts), 0)


async def test_references_resolve_against_stored_rows_alone(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    """Each sheet on its own, referring only to rows already in the database."""
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    await run_apply(u, parsed_file(full_file()), actor)

    singles: list[tuple[str, dict[str, str]]] = [
        ("departments", {"code": "SE", "name": "Make-Believe Engineering", "faculty_code": "fit"}),
        ("staff", {"login": "d.second", "full_name": "Dot Second", "role": "dean_office",
                   "faculty_code": "FIT"}),
        ("groups", {"code": "CS-23", "department_code": "CS", "curator_login": "c.mirelle"}),
        ("subjects", {"code": "ALG", "name": "Algorithms for Nobody", "department_code": "CS"}),
        ("students", {"login": "s.gamma", "full_name": "Gil Gamma", "group_code": "CS-21"}),
        ("lessons", {"term_code": "AUT-26", "group_code": "CS-22", "subject_code": "PROG",
                     "teacher_login": "t.zorbin",
                     "weekday": "5", "starts_at": "08:00", "ends_at": "09:20",
                     "building": "Tower of Nowhere", "room": "7B"}),
    ]  # fmt: skip
    for sheet, row in singles:
        applied = await run_apply(u, parsed_file({sheet: [row]}), actor)
        assert applied.counts == {sheet: Counts(1, 0, 0)}, sheet


async def test_empty_optional_cells_never_clear(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    await run_apply(u, parsed_file(full_file()), actor)

    blank = full_file()
    blank["groups"][0].update(curator_login="", admission_year="")
    blank["lessons"][0].update(building="", room="")
    applied = await run_apply(u, parsed_file(blank), actor)

    assert applied.counts == unchanged(FULL_COUNTS)
    assert (
        await scalar(
            u,
            "SELECT c.login FROM study_groups g JOIN users c ON c.id = g.curator_id"
            " WHERE g.code = 'CS-21'",
        )
        == "c.mirelle"
    )
    year = "SELECT admission_year FROM study_groups WHERE code = 'CS-21'"
    assert await scalar(u, year) == 2025
    assert (
        await scalar(
            u,
            "SELECT r.name FROM lessons l JOIN rooms r ON r.id = l.room_id"
            " JOIN study_groups g ON g.id = l.group_id WHERE g.code = 'CS-21'",
        )
        == "101"
    )


# --- row errors ----------------------------------------------------------------------


def base_file() -> Sheets:
    """A valid file every error case adds exactly one bad row to."""
    return {
        "terms": [
            {
                "code": "AUT-26",
                "name": "Autumn 2026",
                "starts_on": "2026-09-01",
                "ends_on": "2026-12-25",
            }
        ],
        "faculties": [{"code": "FIT", "name": "Faculty of Imaginary Technology"}],
        "departments": [{"code": "CS", "name": "Pretend Computing", "faculty_code": "FIT"}],
        "staff": [
            {"login": "t.base", "full_name": "Tilda Base", "role": "teacher"},
            {"login": "c.base", "full_name": "Cyril Base", "role": "curator"},
        ],
        "groups": [{"code": "CS-21", "department_code": "CS", "curator_login": "c.base"}],
        "subjects": [{"code": "PROG", "name": "Programming of Dreams", "department_code": "CS"}],
        "students": [{"login": "s.base", "full_name": "Sven Base", "group_code": "CS-21"}],
        "rooms": [{"building": "Main A", "name": "101"}],
        "lessons": [
            {
                "term_code": "AUT-26",
                "group_code": "CS-21",
                "subject_code": "PROG",
                "teacher_login": "t.base",
                "weekday": "1",
                "starts_at": "09:00",
                "ends_at": "10:30",
                "building": "Main A",
                "room": "101",
            }
        ],
    }


LESSON = {
    "term_code": "AUT-26",
    "group_code": "CS-21",
    "subject_code": "PROG",
    "teacher_login": "t.base",
    "weekday": "2",
    "starts_at": "09:00",
    "ends_at": "10:30",
}
TERM = {"name": "Spring 2027", "starts_on": "2027-02-01", "ends_on": "2027-06-30"}
STAFF = {"full_name": "Pat Example"}
STUDENT = {"full_name": "Sam Example", "group_code": "CS-21"}

# (sheet, added row, column, code). The database has t.db (teacher) and s.db (student).
ERROR_CASES: list[tuple[str, dict[str, str], str, str]] = [
    ("terms", {"code": "SPR-27", **TERM, "starts_on": "31.02.2027"}, "starts_on", "invalid_date"),
    ("terms", {"code": "SPR-27", **TERM, "ends_on": "2027-01-10"}, "ends_on",
     "invalid_date_range"),
    ("faculties", {"code": "FEB", "name": ""}, "name", "required"),
    ("faculties", {"code": "FEB", "name": "\ufdfa" * 20}, "name", "too_long"),  # NFKC grows
    ("faculties", {"code": "#FEB", "name": "Bubbles"}, "code", "invalid_code"),
    ("faculties", {"code": " fit ", "name": "Again"}, "code", "duplicate_in_file"),
    ("departments", {"code": "M", "name": "M", "faculty_code": "NOPE"}, "faculty_code",
     "unknown_faculty"),
    ("staff", {"login": "x!", **STAFF, "role": "teacher"}, "login", "invalid_login"),
    ("staff", {"login": "t.new", **STAFF, "role": "wizard"}, "role", "invalid_role"),
    ("staff", {"login": "d.new", **STAFF, "role": "dean_office"}, "faculty_code",
     "faculty_required"),
    ("staff", {"login": "t.new", **STAFF, "role": "teacher", "faculty_code": "FIT"},
     "faculty_code", "faculty_not_allowed"),
    ("staff", {"login": "d.new", **STAFF, "role": "dean_office", "faculty_code": "NOPE"},
     "faculty_code", "unknown_faculty"),
    ("staff", {"login": "t.db", **STAFF, "role": "curator"}, "role", "role_mismatch"),
    ("staff", {"login": "T.Base", **STAFF, "role": "teacher"}, "login", "duplicate_in_file"),
    ("groups", {"code": "CS-22", "department_code": "NOPE"}, "department_code",
     "unknown_department"),
    ("groups", {"code": "CS-22", "department_code": "CS", "curator_login": "c.nobody"},
     "curator_login", "unknown_curator"),
    ("groups", {"code": "CS-22", "department_code": "CS", "curator_login": "t.db"},
     "curator_login", "not_a_curator"),
    ("groups", {"code": "CS-22", "department_code": "CS", "curator_login": "t.base"},
     "curator_login", "not_a_curator"),
    ("groups", {"code": "CS-22", "department_code": "CS", "admission_year": "1989"},
     "admission_year", "invalid_year"),
    ("groups", {"code": "CS-22", "department_code": "CS", "admission_year": "21st"},
     "admission_year", "invalid_year"),
    ("subjects", {"code": "ALG", "name": "Algebra", "department_code": "NOPE"},
     "department_code", "unknown_department"),
    ("students", {"login": "s.new", **STUDENT, "group_code": "NOPE"}, "group_code",
     "unknown_group"),
    ("students", {"login": "t.base", **STUDENT}, "login", "duplicate_in_file"),
    ("students", {"login": "s.base", **STUDENT}, "login", "duplicate_in_file"),
    ("students", {"login": "t.db", **STUDENT}, "login", "role_mismatch"),
    ("rooms", {"building": " Main  A ", "name": "101"}, "name", "duplicate_in_file"),
    ("lessons", {**LESSON, "weekday": "8"}, "weekday", "invalid_weekday"),
    ("lessons", {**LESSON, "starts_at": "24:00"}, "starts_at", "invalid_time"),
    ("lessons", {**LESSON, "starts_at": "11:00"}, "ends_at", "invalid_time_range"),
    ("lessons", {**LESSON, "week_parity": "weekly"}, "week_parity", "invalid_week_parity"),
    ("lessons", {**LESSON, "term_code": "NOPE"}, "term_code", "unknown_term"),
    ("lessons", {**LESSON, "type": "seminar"}, "type", "invalid_lesson_type"),
    ("lessons", {**LESSON, "group_code": "NOPE"}, "group_code", "unknown_group"),
    ("lessons", {**LESSON, "subject_code": "NOPE"}, "subject_code", "unknown_subject"),
    ("lessons", {**LESSON, "teacher_login": "t.nobody"}, "teacher_login", "unknown_teacher"),
    ("lessons", {**LESSON, "teacher_login": "s.db"}, "teacher_login", "not_a_teacher"),
    ("lessons", {**LESSON, "teacher_login": "s.base"}, "teacher_login", "not_a_teacher"),
    ("lessons", {**LESSON, "building": "Main A"}, "room", "room_incomplete"),
    ("lessons", {**LESSON, "room": "101"}, "building", "room_incomplete"),
    ("lessons", {**LESSON, "building": "Main A", "room": "999"}, "room", "unknown_room"),
    ("lessons", {**LESSON, "weekday": "1", "starts_at": "9:00", "week_parity": "ALL"},
     "group_code", "duplicate_in_file"),
]  # fmt: skip


def test_every_row_error_code_is_covered() -> None:
    assert ENGINE_ERROR_CODES | {"formula_not_allowed", "too_long"} == ROW_ERROR_CODES
    assert {case[3] for case in ERROR_CASES} == ENGINE_ERROR_CODES


@pytest.mark.parametrize(
    ("sheet", "row", "column", "code"),
    ERROR_CASES,
    ids=[f"{c[0]}-{c[3]}-{i}" for i, c in enumerate(ERROR_CASES)],
)
async def test_row_error(
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    tenants: Tenants,
    sheet: str,
    row: dict[str, str],
    column: str,
    code: str,
) -> None:
    u = tenants.a
    await make_user(app_engine, owner_engine, u, "teacher", login="t.db")
    await make_user(app_engine, owner_engine, u, "student", login="s.db")
    assert (await run_preview(u, parsed_file(base_file()))).errors == []

    sheets = base_file()
    sheets[sheet].append(row)
    result = await run_preview(u, parsed_file(sheets))

    assert result.errors == [RowError(sheet, len(sheets[sheet]) + 1, column, code)]


async def test_parser_errors_pass_through_without_required_duplicates(tenants: Tenants) -> None:
    sheets = base_file()
    sheets["faculties"].append({"code": "FEB", "name": ""})  # parser blanked a too-long name
    sheets["staff"][0]["full_name"] = ""  # parser blanked a formula
    parser_errors = [
        RowError("staff", 2, "full_name", "formula_not_allowed"),
        RowError("faculties", 3, "name", "too_long"),
    ]
    result = await run_preview(tenants.a, parsed_file(sheets, errors=parser_errors))
    assert result.errors == list(reversed(parser_errors))  # sorted by sheet order


async def test_errors_are_sorted_and_do_not_cascade(tenants: Tenants) -> None:
    sheets = base_file()
    sheets["faculties"].append({"code": "FEB", "name": ""})  # invalid row, valid key
    sheets["departments"].append({"code": "ECON", "name": "Economics", "faculty_code": "FEB"})
    sheets["staff"].append(
        {"login": "d.feb", "full_name": "Dina Feb", "role": "dean_office", "faculty_code": "FEB"}
    )
    sheets["staff"].append({"login": "c.odd", "full_name": "", "role": "magician"})
    sheets["groups"].append({"code": "EC-21", "department_code": "ECON", "curator_login": "c.odd"})
    sheets["lessons"].append({**LESSON, "weekday": "9", "starts_at": "x", "ends_at": ""})

    result = await run_preview(tenants.a, parsed_file(sheets))

    assert result.errors == [
        RowError("faculties", 3, "name", "required"),
        RowError("staff", 5, "full_name", "required"),
        RowError("staff", 5, "role", "invalid_role"),
        RowError("lessons", 3, "weekday", "invalid_weekday"),
        RowError("lessons", 3, "starts_at", "invalid_time"),
        RowError("lessons", 3, "ends_at", "required"),
    ]
    assert result.counts["departments"] == Counts(2, 0, 0)  # rows without errors only
    assert result.new_accounts == 4  # t.base, c.base, d.feb, s.base


async def test_rejected_apply_writes_nothing(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    sheets = full_file()
    sheets["lessons"][1]["teacher_login"] = "t.nobody"
    tables = await table_counts(u)

    async with transaction(u) as db:  # the caller commits: still nothing may land
        with pytest.raises(ImportRejected) as rejected:
            await apply(db, parsed_file(sheets), actor=actor, client=CLIENT, file_name="x.xlsx")

    assert rejected.value.preview.errors == [
        RowError("lessons", 3, "teacher_login", "unknown_teacher")
    ]
    assert rejected.value.preview.new_accounts == 6
    assert await table_counts(u) == tables


# --- existing accounts -----------------------------------------------------------------


async def test_existing_accounts_keep_role_and_password(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    for login, role in (
        ("t.db", "teacher"),
        ("t.db2", "teacher"),
        ("adm.db", "university_admin"),
        ("gl.db", "group_leader"),
        ("s.db", "student"),
    ):
        await make_user(app_engine, owner_engine, u, role, login=login)
    await run_apply(u, parsed_file(base_file()), actor)
    before = await accounts_state(u)

    wrong = base_file()
    wrong["staff"] += [
        {"login": "t.db", "full_name": "Tad Db", "role": "curator"},
        {"login": "adm.db", "full_name": "Ada Db", "role": "rectorate"},
    ]
    wrong["students"].append({"login": "t.db2", "full_name": "Tod Db", "group_code": "CS-21"})
    with pytest.raises(ImportRejected) as rejected:
        await run_apply(u, parsed_file(wrong), actor)
    assert rejected.value.preview.errors == [
        RowError("staff", 4, "role", "role_mismatch"),
        RowError("staff", 5, "role", "role_mismatch"),
        RowError("students", 3, "login", "role_mismatch"),
    ]

    right = base_file()
    right["staff"].append({"login": "t.db", "full_name": "Tad Db", "role": "Teacher"})
    right["students"] += [
        {"login": "GL.db", "full_name": "Gala Leader", "group_code": "CS-21"},
        {"login": "s.db", "full_name": "Sid Db", "group_code": "CS-21"},
    ]
    applied = await run_apply(u, parsed_file(right), actor)

    assert applied.credentials == []
    assert applied.counts["staff"] == Counts(0, 1, 2)
    assert applied.counts["students"] == Counts(0, 2, 1)
    assert await accounts_state(u) == before
    assert await rows(
        u, "SELECT login, role, full_name FROM users WHERE login IN ('gl.db', 't.db') ORDER BY 1"
    ) == [("gl.db", "group_leader", "Gala Leader"), ("t.db", "teacher", "Tad Db")]


# --- tenants, concurrency, conflicts -------------------------------------------------


async def test_universities_are_independent(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    actor_a = await admin_of(app_engine, owner_engine, tenants.a)
    actor_b = await admin_of(app_engine, owner_engine, tenants.b)
    await run_apply(tenants.a, parsed_file(full_file()), actor_a)

    foreign = {
        "departments": [{"code": "ECON", "name": "Economics", "faculty_code": "FIT"}],
        "groups": [{"code": "EC-21", "department_code": "CS", "curator_login": "c.mirelle"}],
        "students": [{"login": "s.gamma", "full_name": "Gil Gamma", "group_code": "CS-21"}],
    }
    result = await run_preview(tenants.b, parsed_file(foreign))
    assert result.errors == [
        RowError("departments", 2, "faculty_code", "unknown_faculty"),
        RowError("groups", 2, "department_code", "unknown_department"),
        RowError("groups", 2, "curator_login", "unknown_curator"),
        RowError("students", 2, "group_code", "unknown_group"),
    ]

    full_b = full_file()
    full_b["rooms"][0]["building"] = "Main B"
    full_b["lessons"][0]["building"] = "Main B"
    applied_b = await run_apply(tenants.b, parsed_file(full_b), actor_b)
    assert applied_b.counts == FULL_COUNTS
    assert len(applied_b.credentials) == 6
    ids_a = {r[0] for r in await rows(tenants.a, "SELECT id FROM faculties")}
    ids_b = {r[0] for r in await rows(tenants.b, "SELECT id FROM faculties")}
    assert len(ids_a) == len(ids_b) == 1
    assert ids_a.isdisjoint(ids_b)
    counts_a, counts_b = await table_counts(tenants.a), await table_counts(tenants.b)
    assert counts_a == counts_b


async def test_concurrent_imports_do_not_interleave(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    parsed = parsed_file(full_file())

    first, second = await asyncio.gather(run_apply(u, parsed, actor), run_apply(u, parsed, actor))

    outcomes = sorted([first, second], key=lambda a: len(a.credentials), reverse=True)
    assert outcomes[0].counts == FULL_COUNTS
    assert outcomes[1].counts == unchanged(FULL_COUNTS)
    assert len(outcomes[0].credentials) == 6
    assert outcomes[1].credentials == []
    assert await scalar(u, "SELECT count(*) FROM users") == 7  # six + the admin
    assert await scalar(u, "SELECT count(*) FROM structure_imports") == 2


@pytest.mark.parametrize("collision", ["account", "faculty"])
async def test_concurrent_manual_change_is_a_conflict(
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    tenants: Tenants,
    monkeypatch: pytest.MonkeyPatch,
    collision: str,
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    hash_passwords = engine._temporary_passwords

    async def slow_hashing(count: int) -> list[tuple[str, str]]:
        # While the import hashes passwords (after planning), someone commits by hand.
        if collision == "account":
            await make_user(app_engine, owner_engine, u, "student", login="s.beta")
        else:
            async with app_engine.begin() as conn:
                await set_tenant(conn, u)
                await insert(conn, "faculties", code="FIT", name="Made by hand")
        return await hash_passwords(count)

    monkeypatch.setattr(engine, "_temporary_passwords", slow_hashing)
    with pytest.raises(ApiError) as conflict:
        await run_apply(u, parsed_file(full_file()), actor)

    assert (conflict.value.status_code, conflict.value.code) == (409, "import_conflict")
    tables = await table_counts(u)
    assert tables["structure_imports"] == 0
    assert tables["users"] == (2 if collision == "account" else 1)  # admin (+ hand-made)
    assert tables["faculties"] == (1 if collision == "faculty" else 0)
    assert tables["study_groups"] == 0


# --- Unicode -------------------------------------------------------------------------


async def test_cyrillic_and_kazakh_round_trip(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    u = tenants.a
    actor = await admin_of(app_engine, owner_engine, u)
    sheets: Sheets = {
        "faculties": [{"code": "ФИТ", "name": "Факультет  Әлемдік Ұғымдар"}],
        "departments": [{"code": "ақпарат", "name": "Кафедра Ғажайып", "faculty_code": "фит"}],
        "groups": [{"code": "ис-21", "department_code": "АҚПАРАТ"}],
        "students": [{"login": "s.aliya", "full_name": "Әлия  Ұлықбекқызы", "group_code": "ИС-21"}],
    }
    applied = await run_apply(u, parsed_file(sheets), actor)
    assert applied.credentials[0].full_name == "Әлия Ұлықбекқызы"
    assert await rows(
        u,
        "SELECT g.code, d.code, f.code, f.name FROM study_groups g"
        " JOIN departments d ON d.id = g.department_id JOIN faculties f ON f.id = d.faculty_id",
    ) == [("ИС-21", "АҚПАРАТ", "ФИТ", "Факультет Әлемдік Ұғымдар")]
    assert await scalar(u, "SELECT full_name FROM users WHERE login = 's.aliya'") == (
        "Әлия Ұлықбекқызы"
    )

    again = copy.deepcopy(sheets)
    again["groups"][0]["code"] = " Ис-21 "
    again["students"][0]["group_code"] = "ис-21"
    result = await run_apply(u, parsed_file(again), actor)
    assert result.counts == unchanged(applied.counts)
