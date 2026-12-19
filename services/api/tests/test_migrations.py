import asyncio
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

import app.db.models  # noqa: F401
from app.db.base import Base
from tests.conftest import Db, alembic_config


async def _tables(url: str) -> set[str]:
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            rows = await conn.execute(
                text(
                    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                    " AND tablename <> 'alembic_version'"
                )
            )
            return {r[0] for r in rows}
    finally:
        await engine.dispose()


ALL_TABLES = {
    "universities",
    "buildings",
    "users",
    "user_sessions",
    "auth_events",
    "platform_admins",
    "platform_sessions",
    "platform_auth_events",
    "faculties",
    "departments",
    "faculty_staff",
    "study_groups",
    "group_members",
    "subjects",
    "rooms",
    "terms",
    "lessons",
    "structure_imports",
    "grades",
    "grade_events",
    "pilot_requests",
    "student_profiles",
    "pair_slots",
    "room_bookings",
    "shop_purchases",
    "shop_equipped",
    "peer_help",
    "floor_plans",
}


def _diff(connection: Connection) -> list[object]:
    ctx = MigrationContext.configure(connection, opts={"compare_server_default": True})
    return list(compare_metadata(ctx, Base.metadata))


async def _schema_diff(url: str) -> list[object]:
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            return await conn.run_sync(_diff)
    finally:
        await engine.dispose()


def test_upgrade_downgrade_upgrade(migrations_database: Db) -> None:
    cfg = alembic_config(migrations_database.owner_url)
    url = migrations_database.owner_url

    command.upgrade(cfg, "head")
    assert asyncio.run(_tables(url)) == ALL_TABLES

    command.downgrade(cfg, "base")
    assert asyncio.run(_tables(url)) == set()

    command.upgrade(cfg, "head")
    assert asyncio.run(_tables(url)) == ALL_TABLES

    # The models and the migrations describe the same schema.
    assert asyncio.run(_schema_diff(url)) == []


# --- 0004: existing lessons move into a backfilled term ----------------------------------


async def _run(url: str, statements: list[tuple[str, dict[str, Any]]]) -> list[list[Any]]:
    """Each statement in one shared transaction, as the owner role. Returns all rows."""
    engine = create_async_engine(url, poolclass=NullPool)
    results: list[list[Any]] = []
    try:
        async with engine.begin() as conn:
            for sql, params in statements:
                result = await conn.execute(text(sql), params)
                results.append([tuple(r) for r in result] if result.returns_rows else [])
    finally:
        await engine.dispose()
    return results


def _tenant(university_id: uuid.UUID) -> tuple[str, dict[str, Any]]:
    return ("SELECT set_config('app.university_id', :u, true)", {"u": str(university_id)})


def _seed_0003(url: str, slug: str) -> uuid.UUID:
    """One university at revision 0003 with two lessons (fictional data). Returns its id."""
    university = uuid.uuid4()
    ids = {name: uuid.uuid4() for name in ("faculty", "dept", "group", "subject", "teacher")}
    p: dict[str, Any] = {"u": university, "slug": slug, **ids}
    lesson = (
        "INSERT INTO lessons (group_id, subject_id, teacher_id, weekday, starts_at, ends_at,"
        " week_parity, created_at) VALUES (:group, :subject, :teacher, :weekday, '09:00',"
        " '10:30', :parity, :created)"
    )
    # Wednesday 2026-09-09: the backfilled term starts on Monday 2026-09-07.
    created = datetime(2026, 9, 9, 10, tzinfo=UTC)
    asyncio.run(
        _run(
            url,
            [
                ("INSERT INTO universities (id, slug, name) VALUES (:u, :slug, 'Migrated')", p),
                _tenant(university),
                (
                    "INSERT INTO users (id, login, role, password_hash)"
                    " VALUES (:teacher, 'teacher.m', 'teacher', 'not-a-real-hash')",
                    p,
                ),
                ("INSERT INTO faculties (id, code, name) VALUES (:faculty, 'F', 'F')", p),
                (
                    "INSERT INTO departments (id, code, name, faculty_id)"
                    " VALUES (:dept, 'D', 'D', :faculty)",
                    p,
                ),
                (
                    "INSERT INTO study_groups (id, code, department_id)"
                    " VALUES (:group, 'G-1', :dept)",
                    p,
                ),
                (
                    "INSERT INTO subjects (id, code, name, department_id)"
                    " VALUES (:subject, 'S', 'S', :dept)",
                    p,
                ),
                (lesson, {**p, "weekday": 1, "parity": "all", "created": created}),
                (
                    lesson,
                    {**p, "weekday": 2, "parity": "odd", "created": created + timedelta(days=3)},
                ),
            ],
        )
    )
    return university


_LESSONS_AT_HEAD = (
    "SELECT l.weekday, l.week_parity, l.lesson_type, t.code, t.name, t.starts_on, t.ends_on"
    " FROM lessons l JOIN terms t ON t.id = l.term_id AND t.university_id = l.university_id"
    " ORDER BY l.weekday"
)


def test_0004_moves_existing_lessons_into_a_backfilled_term(migrations_database: Db) -> None:
    cfg = alembic_config(migrations_database.owner_url)
    url = migrations_database.owner_url
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "0003")
    first = _seed_0003(url, "migrated-one")
    second = _seed_0003(url, "migrated-two")
    empty = uuid.uuid4()
    asyncio.run(
        _run(
            url,
            [
                (
                    "INSERT INTO universities (id, slug, name) VALUES (:u, 'no-lessons', 'E')",
                    {"u": empty},
                )
            ],
        )
    )

    command.upgrade(cfg, "head")

    monday = date(2026, 9, 7)
    expected_term = ("TERM-1", "Timetable loaded before terms", monday, monday + timedelta(125))
    for university in (first, second):
        (_, rows, terms) = asyncio.run(
            _run(
                url,
                [
                    _tenant(university),
                    (_LESSONS_AT_HEAD, {}),
                    ("SELECT count(*) FROM terms", {}),
                ],
            )
        )
        assert rows == [
            (1, "all", "lecture", *expected_term),
            (2, "odd", "lecture", *expected_term),
        ]
        assert terms == [(1,)]  # one term per university, and only its own is visible
    assert expected_term[3].weekday() == 6  # the backfilled term ends on a Sunday
    # A university without lessons gets no invented term.
    (_, terms) = asyncio.run(_run(url, [_tenant(empty), ("SELECT count(*) FROM terms", {})]))
    assert terms == [(0,)]
    # Without a university the migration role still sees nothing: FORCE is back on.
    (lessons, terms) = asyncio.run(
        _run(url, [("SELECT count(*) FROM lessons", {}), ("SELECT count(*) FROM terms", {})])
    )
    assert (lessons, terms) == ([(0,)], [(0,)])

    # A second term repeats the Monday slot; the old key cannot hold both.
    asyncio.run(
        _run(
            url,
            [
                _tenant(first),
                (
                    "INSERT INTO terms (code, name, starts_on, ends_on)"
                    " VALUES ('2027-SPRING', 'Spring', '2027-02-01', '2027-05-30')",
                    {},
                ),
                (
                    "INSERT INTO lessons (term_id, group_id, subject_id, teacher_id, weekday,"
                    " starts_at, ends_at, lesson_type)"
                    " SELECT t.id, l.group_id, l.subject_id, l.teacher_id, l.weekday, l.starts_at,"
                    " '11:00', 'lab' FROM lessons l, terms t"
                    " WHERE l.weekday = 1 AND t.code = '2027-SPRING'",
                    {},
                ),
            ],
        )
    )

    command.downgrade(cfg, "0003")

    (_, rows) = asyncio.run(
        _run(
            url,
            [
                _tenant(first),
                ("SELECT weekday, week_parity, ends_at::text FROM lessons ORDER BY weekday", {}),
            ],
        )
    )
    # The Monday lesson of the later term survived; nothing else was lost.
    assert rows == [(1, "all", "11:00:00"), (2, "odd", "10:30:00")]
    (_, rows) = asyncio.run(_run(url, [_tenant(second), ("SELECT count(*) FROM lessons", {})]))
    assert rows == [(2,)]
    assert "terms" not in asyncio.run(_tables(url))

    command.upgrade(cfg, "head")  # and forward again over the same data
    (_, rows) = asyncio.run(_run(url, [_tenant(first), (_LESSONS_AT_HEAD, {})]))
    assert [(r[0], r[2], r[3]) for r in rows] == [
        (1, "lecture", "TERM-1"),
        (2, "lecture", "TERM-1"),
    ]

    command.downgrade(cfg, "base")  # leave the shared database empty and at head
    command.upgrade(cfg, "head")
    assert asyncio.run(_schema_diff(url)) == []
