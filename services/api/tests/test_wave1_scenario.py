"""The wave 1 gate (ROADMAP) end to end, over HTTP against real Postgres and Redis.

"The admin creates a teacher -> the teacher signs in -> sets and corrects a grade -> the
grade audit log holds two events linked by hash." Only the first admin is made directly
in the database (a university's first admin comes from the platform); everything else
goes through the API the way the web client does it.

A university of its own, so its chain starts at the genesis hash.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import date
from typing import Any

import httpx
import pyotp
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.grades.chain import GENESIS, event_hash, fields_of
from app.grades.models import GradeEvent
from app.main import create_app
from app.security import ratelimit
from app.structure.imports.files import XLSX_CONTENT_TYPE
from tests.auth_helpers import bearer, client_for, make_user, new_password, sign_in
from tests.import_files_helpers import xlsx_bytes
from tests.structure_helpers import set_tenant

MONDAY = date(2026, 11, 23)  # in the term below, in the past, a Monday


@pytest.fixture
async def client(database: object, reset_app_singletons: None) -> AsyncIterator[httpx.AsyncClient]:
    await ratelimit.get_redis().flushdb()
    application: FastAPI = create_app()
    async for c in client_for(application):
        yield c
    await ratelimit.get_redis().flushdb()


async def new_university(owner_engine: AsyncEngine) -> uuid.UUID:
    async with owner_engine.begin() as conn:
        row = await conn.execute(
            text("INSERT INTO universities (slug, name) VALUES (:s, :n) RETURNING id"),
            {"s": f"wave1-{uuid.uuid4().hex[:8]}", "n": "Wave 1 University"},
        )
        return uuid.UUID(str(row.scalar_one()))


def structure(teacher_login: str) -> bytes:
    """One group with one student and one Monday practice of the new teacher."""
    return xlsx_bytes(
        {
            "terms": [
                ["code", "name", "starts_on", "ends_on"],
                ["2026-FALL", "Fall 2026", "2026-09-01", "2026-12-31"],
            ],
            "faculties": [["code", "name"], ["FIT", "Information Technology"]],
            "departments": [["code", "name", "faculty_code"], ["CS", "Computer Science", "FIT"]],
            "groups": [["code", "department_code", "curator_login"], ["CS-24", "CS", ""]],
            "subjects": [["code", "name", "department_code"], ["ALG", "Algorithms", "CS"]],
            "students": [
                ["login", "full_name", "group_code"],
                ["st.wave1", "Student One", "CS-24"],
            ],
            "lessons": [
                [
                    "term_code",
                    "group_code",
                    "subject_code",
                    "teacher_login",
                    "weekday",
                    "starts_at",
                    "ends_at",
                    "week_parity",
                    "type",
                    "building",
                    "room",
                ],
                [
                    "2026-FALL",
                    "CS-24",
                    "ALG",
                    teacher_login,
                    1,
                    "09:00",
                    "10:20",
                    "all",
                    "practice",
                    "",
                    "",
                ],
            ],
        }
    )


async def import_structure(client: httpx.AsyncClient, headers: dict[str, str], data: bytes) -> None:
    sent = headers | {"Content-Type": XLSX_CONTENT_TYPE}
    previewed = await client.post("/admin/imports/preview", content=data, headers=sent)
    assert previewed.status_code == 200, previewed.text
    assert previewed.json()["errors"] == [], previewed.json()
    applied = await client.post(
        "/admin/imports/apply",
        content=data,
        headers=sent,
        params={"sha256": previewed.json()["sha256"]},
    )
    assert applied.status_code == 200, applied.text


async def first_sign_in(
    client: httpx.AsyncClient, slug: str, login: str, temporary: str
) -> dict[str, Any]:
    """Temporary password -> own password -> TOTP enrolment -> a session."""
    step = (
        await client.post(
            "/auth/login", json={"university": slug, "login": login, "password": temporary}
        )
    ).json()
    assert step["status"] == "password_change_required", step
    step = (
        await client.post(
            "/auth/password/initial",
            json={"challenge_token": step["challenge_token"], "new_password": new_password()},
        )
    ).json()
    assert step["status"] == "totp_enrollment_required", step
    challenge = step["challenge_token"]
    secret = (await client.post("/auth/totp/enroll", json={"challenge_token": challenge})).json()[
        "secret"
    ]
    done = await client.post(
        "/auth/totp/enroll/confirm",
        json={"challenge_token": challenge, "code": pyotp.TOTP(secret).now()},
    )
    assert done.status_code == 200, done.text
    body: dict[str, Any] = done.json()
    assert body["status"] == "ok"
    tokens: dict[str, Any] = body["tokens"]
    return tokens


async def stored_events(engine: AsyncEngine, university_id: uuid.UUID) -> list[GradeEvent]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        rows = (await conn.execute(text("SELECT * FROM grade_events ORDER BY seq"))).mappings()
        return [GradeEvent(**{k: v for k, v in r.items()}) for r in rows]


async def test_admin_creates_teacher_who_sets_and_corrects_a_grade(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    university = await new_university(owner_engine)
    admin = await make_user(
        app_engine, owner_engine, university, "university_admin", with_totp=True
    )
    assert admin.university_slug is not None
    as_admin = bearer(await sign_in(client, admin))

    # 1. The admin issues the teacher's account and loads the timetable.
    teacher_login = f"t.wave1-{uuid.uuid4().hex[:6]}"
    issued = await client.post(
        "/admin/users", json={"login": teacher_login, "role": "teacher"}, headers=as_admin
    )
    assert issued.status_code == 201, issued.text
    teacher_id = issued.json()["user"]["id"]
    await import_structure(client, as_admin, structure(teacher_login))

    # 2. The teacher signs in for the first time.
    as_teacher = bearer(
        await first_sign_in(
            client, admin.university_slug, teacher_login, issued.json()["temporary_password"]
        )
    )
    (lesson,) = (await client.get("/structure/lessons", headers=as_teacher)).json()
    assert lesson["teacher"]["id"] == teacher_id
    (student,) = (
        await client.get(f"/structure/groups/{lesson['group']['id']}/members", headers=as_teacher)
    ).json()

    # 3. Sets a grade, then corrects it.
    url = f"/grades/{student['id']}/lessons/{lesson['id']}"
    first = await client.put(
        url, json={"held_on": MONDAY.isoformat(), "points": 70}, headers=as_teacher
    )
    assert first.status_code == 200, first.text
    second = await client.put(
        url, json={"held_on": MONDAY.isoformat(), "points": 85}, headers=as_teacher
    )
    assert second.status_code == 200, second.text
    assert second.json()["id"] == first.json()["id"]
    assert second.json()["points"] == 85

    # 4. Two events in the history, the second linked to the first by hash.
    history = (await client.get(f"/grades/{first.json()['id']}/history", headers=as_teacher)).json()
    assert history["intact"] is True
    assert [(e["old_points"], e["new_points"]) for e in history["events"]] == [(None, 70), (70, 85)]
    assert {e["actor_id"] for e in history["events"]} == {teacher_id}

    one, two = await stored_events(app_engine, university)
    assert (one.seq, two.seq) == (1, 2)
    assert one.prev_hash == GENESIS
    assert two.prev_hash == one.hash
    assert one.hash == event_hash(GENESIS, fields_of(one))
    assert two.hash == event_hash(one.hash, fields_of(two))

    chain = (await client.get("/grades/chain", headers=as_admin)).json()
    assert chain == {"ok": True, "events": 2, "first_broken_seq": None, "unlogged_grades": 0}
