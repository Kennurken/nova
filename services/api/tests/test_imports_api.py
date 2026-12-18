"""Structure import over HTTP (B2): preview, apply, history, template, access, safety.

Real requests through the ASGI app against real Postgres. The sample files are fictional.
"""

import copy
import hashlib
import io
import uuid
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from app.settings import get_settings
from app.structure.imports.files import CSV_CONTENT_TYPE, XLSX_CONTENT_TYPE
from tests.auth_helpers import (
    Account,
    bearer,
    client_for,
    login,
    make_platform_admin,
    make_user,
    new_password,
    sign_in,
)
from tests.conftest import Tenants
from tests.import_files_helpers import SAMPLE, csv_bytes, xlsx_bytes
from tests.structure_helpers import set_tenant

DATA = Path(__file__).parent / "data"
SAMPLE_XLSX = (DATA / "structure_sample.xlsx").read_bytes()
SAMPLE_CSV = (DATA / "structure_sample_students.csv").read_bytes()
Headers = dict[str, str]

SAMPLE_COUNTS = {
    sheet: {"created": len(rows) - 1, "updated": 0, "unchanged": 0}
    for sheet, rows in SAMPLE.items()
}
NEW_LOGINS = {str(row[0]) for sheet in ("staff", "students") for row in SAMPLE[sheet][1:]}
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
ROUTES = (
    ("POST", "/admin/imports/preview"),
    ("POST", "/admin/imports/apply?sha256=" + "0" * 64),
    ("GET", "/admin/imports"),
    ("GET", "/admin/imports/template"),
)


def unchanged(counts: dict[str, dict[str, int]]) -> dict[str, dict[str, int]]:
    return {
        s: {"created": 0, "updated": 0, "unchanged": sum(c.values())} for s, c in counts.items()
    }


# --- fixtures and helpers ---------------------------------------------------------------


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def admin_of(
    client: httpx.AsyncClient,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    university_id: uuid.UUID,
) -> tuple[Account, Headers]:
    admin = await make_user(
        app_engine, owner_engine, university_id, "university_admin", with_totp=True
    )
    return admin, bearer(await sign_in(client, admin))


async def upload(
    client: httpx.AsyncClient,
    route: str,
    headers: Headers,
    data: bytes,
    content_type: str | None = XLSX_CONTENT_TYPE,
    **params: str,
) -> httpx.Response:
    sent = dict(headers)
    if content_type is not None:
        sent["Content-Type"] = content_type
    return await client.post(f"/admin/imports/{route}", content=data, headers=sent, params=params)


async def preview_and_apply(
    client: httpx.AsyncClient,
    headers: Headers,
    data: bytes,
    content_type: str = XLSX_CONTENT_TYPE,
    **params: str,
) -> httpx.Response:
    previewed = await upload(client, "preview", headers, data, content_type, **params)
    assert previewed.status_code == 200, previewed.text
    return await upload(
        client, "apply", headers, data, content_type, sha256=previewed.json()["sha256"], **params
    )


async def table_counts(engine: AsyncEngine, university_id: uuid.UUID) -> dict[str, int]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        return {
            t: (await conn.execute(text(f"SELECT count(*) FROM {t}"))).scalar_one() for t in TABLES
        }


async def tenant_texts(engine: AsyncEngine, university_id: uuid.UUID, sql: str) -> list[str]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        return [str(r[0]) for r in await conn.execute(text(sql))]


def sample_with(**changes: list[list[object]]) -> bytes:
    sheets = copy.deepcopy(SAMPLE)
    for sheet, extra in changes.items():
        sheets[sheet].extend(extra)
    return xlsx_bytes(sheets)


# --- end to end ------------------------------------------------------------------------


async def test_end_to_end_with_the_sample_workbook(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin, h = await admin_of(client, app_engine, owner_engine, tenants.a)

    previewed = await upload(client, "preview", h, SAMPLE_XLSX)
    assert previewed.status_code == 200, previewed.text
    body = previewed.json()
    assert body["sha256"] == hashlib.sha256(SAMPLE_XLSX).hexdigest()
    assert (body["format"], body["valid"], body["error_count"]) == ("xlsx", True, 0)
    assert (body["errors"], body["errors_truncated"]) == ([], False)
    assert body["counts"] == SAMPLE_COUNTS
    assert body["new_accounts"] == len(NEW_LOGINS) == 10

    applied = await upload(
        client, "apply", h, SAMPLE_XLSX, sha256=body["sha256"], filename="plan.xlsx"
    )
    assert applied.status_code == 200, applied.text
    assert applied.headers["cache-control"] == "no-store"
    result = applied.json()
    assert result["counts"] == SAMPLE_COUNTS
    credentials = {c["login"]: c for c in result["credentials"]}
    assert set(credentials) == NEW_LOGINS
    assert credentials["teacher.one"]["role"] == "teacher"
    assert credentials["student.001"]["full_name"] == "Student Sample One"

    faculties = (await client.get("/structure/faculties", headers=h)).json()
    assert sorted(f["code"] for f in faculties) == ["FHS", "FIT"]
    assert len((await client.get("/structure/lessons", headers=h)).json()) == 4
    groups = (await client.get("/structure/groups", headers=h)).json()
    assert sorted(g["code"] for g in groups) == ["CS-21", "SE-22"]

    slug = admin.university_slug
    student = Account(
        uuid.uuid4(), slug, "student.001", credentials["student.001"]["temporary_password"]
    )
    first = (await login(client, student)).json()
    assert first["status"] == "password_change_required"
    done = await client.post(
        "/auth/password/initial",
        json={"challenge_token": first["challenge_token"], "new_password": new_password()},
    )
    assert done.json()["status"] == "ok", done.text
    lessons = (await client.get("/structure/lessons", headers=bearer(done.json()["tokens"]))).json()
    assert sorted((x["group"]["code"], x["subject"]["code"]) for x in lessons) == [
        ("CS-21", "ALG"),
        ("CS-21", "DB"),
    ]

    teacher = Account(
        uuid.uuid4(), slug, "teacher.one", credentials["teacher.one"]["temporary_password"]
    )
    assert (await login(client, teacher)).json()["status"] == "password_change_required"

    again = await upload(
        client, "apply", h, SAMPLE_XLSX, sha256=body["sha256"], filename="again.xlsx"
    )
    assert again.status_code == 200, again.text
    assert again.json()["counts"] == unchanged(SAMPLE_COUNTS)
    assert again.json()["credentials"] == []

    history = (await client.get("/admin/imports", headers=h)).json()
    assert [r["file_name"] for r in history] == ["again.xlsx", "plan.xlsx"]
    assert [r["id"] for r in history] == [again.json()["import_id"], result["import_id"]]
    for record in history:
        assert record["actor_login"] == admin.login
        assert record["actor_id"] == str(admin.id)
        assert record["file_sha256"] == body["sha256"]
        assert record["file_format"] == "xlsx"
    assert history[0]["counts"] == unchanged(SAMPLE_COUNTS)
    assert history[1]["counts"] == SAMPLE_COUNTS
    assert len((await client.get("/admin/imports?limit=1&offset=1", headers=h)).json()) == 1


async def test_csv_after_the_workbook_changes_nothing(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    assert (await preview_and_apply(client, h, SAMPLE_XLSX)).status_code == 200

    semicolon = csv_bytes([list(map(str, row)) for row in SAMPLE["students"]], delimiter=";")
    for data in (SAMPLE_CSV, semicolon):
        applied = await preview_and_apply(client, h, data, CSV_CONTENT_TYPE, sheet="students")
        assert applied.status_code == 200, applied.text
        assert applied.json()["counts"] == {
            "students": {"created": 0, "updated": 0, "unchanged": 6}
        }
        assert applied.json()["credentials"] == []


async def test_a_full_sheet_fits_in_the_app_role_limits(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    """OPT-007: 2000 students (the sheet limit) means 2000 password hashes inside the
    apply transaction, longer than the role's 10 s idle limit on a slow machine."""
    rows = get_settings().import_max_rows_per_sheet
    extra = rows - (len(SAMPLE["students"]) - 1)
    data = sample_with(
        students=[[f"student.bulk{n:04d}", f"Student Bulk {n}", "CS-21"] for n in range(extra)]
    )
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)

    applied = await preview_and_apply(client, h, data)

    assert applied.status_code == 200, applied.text
    assert applied.json()["counts"]["students"]["created"] == rows
    assert len(applied.json()["credentials"]) == rows + 4  # the students and the staff


# --- the preview binds the apply --------------------------------------------------------


async def test_apply_needs_the_previewed_file(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    before = await table_counts(app_engine, tenants.a)

    missing = await upload(client, "apply", h, SAMPLE_XLSX)
    assert (missing.status_code, missing.json()["code"]) == (422, "validation_error")
    wrong = await upload(client, "apply", h, SAMPLE_XLSX, sha256="0" * 64)
    assert (wrong.status_code, wrong.json()["code"]) == (409, "preview_mismatch")

    sha = (await upload(client, "preview", h, SAMPLE_XLSX)).json()["sha256"]
    changed = sample_with(faculties=[["FXX", "Faculty of Late Changes"]])
    swapped = await upload(client, "apply", h, changed, sha256=sha)
    assert (swapped.status_code, swapped.json()["code"]) == (409, "preview_mismatch")
    assert await table_counts(app_engine, tenants.a) == before


# --- rejected files ---------------------------------------------------------------------

BAD_FILES: dict[str, tuple[dict[str, list[list[object]]], list[dict[str, Any]]]] = {
    "formula": (
        {"faculties": [["FXX", "=1+1"]]},
        [{"sheet": "faculties", "row": 4, "column": "name", "code": "formula_not_allowed"}],
    ),
    "unknown_reference": (
        {"students": [["student.099", "Student Sample Lost", "NOPE-1"]]},
        [{"sheet": "students", "row": 8, "column": "group_code", "code": "unknown_group"}],
    ),
    "duplicate": (
        {"departments": [["fit-cs", "Department Twice", "FIT"]]},
        [{"sheet": "departments", "row": 5, "column": "code", "code": "duplicate_in_file"}],
    ),
}


@pytest.mark.parametrize("case", sorted(BAD_FILES))
async def test_rejected_file_writes_nothing(
    client: httpx.AsyncClient,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    tenants: Tenants,
    case: str,
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    changes, expected = BAD_FILES[case]
    data = sample_with(**changes)
    before = await table_counts(app_engine, tenants.a)

    previewed = await upload(client, "preview", h, data)
    assert previewed.status_code == 200
    body = previewed.json()
    assert (body["valid"], body["error_count"], body["errors"]) == (False, 1, expected)

    applied = await upload(client, "apply", h, data, sha256=body["sha256"])
    assert applied.status_code == 422
    assert applied.json()["code"] == "import_rejected"
    assert applied.json()["details"] == body
    assert await table_counts(app_engine, tenants.a) == before


async def test_errors_are_capped_but_counted(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    rows: list[list[object]] = [["login", "full_name", "group_code"]]
    rows += [[f"student.{i:04d}", f"Student Sample {i}", "NOPE"] for i in range(612)]
    body = (await upload(client, "preview", h, xlsx_bytes({"students": rows}))).json()
    assert (body["valid"], body["error_count"], body["errors_truncated"]) == (False, 612, True)
    assert len(body["errors"]) == 500
    assert body["errors"][0] == {
        "sheet": "students",
        "row": 2,
        "column": "group_code",
        "code": "unknown_group",
    }


# --- upload safety ----------------------------------------------------------------------


def macro_workbook() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("xl/vbaProject.bin", b"\x00" * 16)
    return buffer.getvalue()


async def test_upload_limits_and_types(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    limit = get_settings().import_max_bytes
    huge = b"x" * (limit + 1)

    declared = await upload(client, "preview", h, huge, CSV_CONTENT_TYPE, sheet="students")
    assert (declared.status_code, declared.json()["code"]) == (413, "file_too_large")

    async def chunks() -> AsyncIterator[bytes]:
        for start in range(0, len(huge), 64 * 1024):
            yield huge[start : start + 64 * 1024]

    streamed = await client.post(
        "/admin/imports/preview",
        content=chunks(),
        params={"sheet": "students"},
        headers={**h, "Content-Type": CSV_CONTENT_TYPE},
    )
    assert (streamed.status_code, streamed.json()["code"]) == (413, "file_too_large")

    async def code_of(data: bytes, content_type: str | None, **params: str) -> tuple[int, str]:
        response = await upload(client, "preview", h, data, content_type, **params)
        return response.status_code, response.json()["code"]

    assert await code_of(SAMPLE_XLSX, "application/pdf") == (415, "unsupported_file_type")
    assert await code_of(SAMPLE_XLSX, None) == (415, "unsupported_file_type")
    assert await code_of(SAMPLE_CSV, XLSX_CONTENT_TYPE) == (415, "unsupported_file_type")
    assert await code_of(SAMPLE_XLSX, CSV_CONTENT_TYPE, sheet="students") == (
        415,
        "unsupported_file_type",
    )
    assert await code_of(macro_workbook(), XLSX_CONTENT_TYPE) == (422, "macros_not_allowed")
    assert await code_of(b"PK\x03\x04" + b"\x17" * 200, XLSX_CONTENT_TYPE) == (
        422,
        "invalid_file",
    )
    assert await code_of(SAMPLE_CSV, CSV_CONTENT_TYPE) == (422, "unknown_sheet")
    too_many = [["login", "full_name", "group_code"]]
    too_many += [[f"student.{i:05d}", "Student Sample", "CS-21"] for i in range(2001)]
    assert await code_of(csv_bytes(too_many), CSV_CONTENT_TYPE, sheet="students") == (
        422,
        "too_many_rows",
    )


# --- access -----------------------------------------------------------------------------


async def call(client: httpx.AsyncClient, method: str, path: str, headers: Headers) -> int:
    if method == "POST":
        response = await client.post(
            path, content=b"\x00garbage, never parsed", headers={**headers, "Content-Type": "x/y"}
        )
    else:
        response = await client.get(path, headers=headers)
    return response.status_code


async def test_only_the_university_admin_gets_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    for method, path in ROUTES:
        assert await call(client, method, path, {}) == 401, path

    for role in ("student", "group_leader", "teacher", "curator", "dean_office", "rectorate"):
        account = await make_user(
            app_engine,
            owner_engine,
            tenants.a,
            role,
            with_totp=role not in ("student", "group_leader"),
        )
        headers = bearer(await sign_in(client, account))
        for method, path in ROUTES:
            assert await call(client, method, path, headers) == 403, (role, path)

    platform = await make_platform_admin(app_engine)
    headers = bearer(await sign_in(client, platform))
    for method, path in ROUTES:
        assert await call(client, method, path, headers) == 403, ("platform", path)
    assert (await table_counts(app_engine, tenants.a))["structure_imports"] == 0


# --- universities -----------------------------------------------------------------------


async def test_universities_do_not_share_imports(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, ha = await admin_of(client, app_engine, owner_engine, tenants.a)
    _, hb = await admin_of(client, app_engine, owner_engine, tenants.b)
    applied_a = (await preview_and_apply(client, ha, SAMPLE_XLSX)).json()

    assert (await client.get("/admin/imports", headers=hb)).json() == []
    for path in ("faculties", "groups", "subjects", "lessons", "rooms"):
        assert (await client.get(f"/structure/{path}", headers=hb)).json() == [], path

    foreign = xlsx_bytes(
        {"departments": [["code", "name", "faculty_code"], ["X-1", "Lost", "FIT"]]}
    )
    body = (await upload(client, "preview", hb, foreign)).json()
    assert body["errors"] == [
        {"sheet": "departments", "row": 2, "column": "faculty_code", "code": "unknown_faculty"}
    ]

    applied_b = (await preview_and_apply(client, hb, SAMPLE_XLSX)).json()
    assert applied_b["counts"] == SAMPLE_COUNTS
    passwords_a = {c["login"]: c["temporary_password"] for c in applied_a["credentials"]}
    passwords_b = {c["login"]: c["temporary_password"] for c in applied_b["credentials"]}
    assert set(passwords_a) == set(passwords_b) == NEW_LOGINS
    assert all(passwords_a[k] != passwords_b[k] for k in NEW_LOGINS)
    sql = "SELECT id FROM users WHERE login LIKE 'student.%' OR login LIKE 'teacher.%'"
    ids_a = set(await tenant_texts(app_engine, tenants.a, sql))
    ids_b = set(await tenant_texts(app_engine, tenants.b, sql))
    assert len(ids_a) == len(ids_b) == 8
    assert ids_a.isdisjoint(ids_b)


# --- secrets, template, OpenAPI ----------------------------------------------------------


async def test_temporary_passwords_are_not_stored(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    applied = await preview_and_apply(client, h, SAMPLE_XLSX, filename="secret-check.xlsx")
    assert applied.headers["cache-control"] == "no-store"
    passwords = [c["temporary_password"] for c in applied.json()["credentials"]]
    assert len(passwords) == 10
    stored = await tenant_texts(
        app_engine, tenants.a, "SELECT row_to_json(s)::text FROM structure_imports s"
    )
    stored += await tenant_texts(app_engine, tenants.a, "SELECT details::text FROM auth_events")
    assert len(stored) >= 11
    for password in passwords:
        assert not any(password in row for row in stored)


async def test_template_downloads_and_is_empty(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    _, h = await admin_of(client, app_engine, owner_engine, tenants.a)
    response = await client.get("/admin/imports/template", headers=h)
    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_CONTENT_TYPE
    assert response.headers["content-disposition"] == (
        'attachment; filename="nova-structure-template.xlsx"'
    )
    empty = await upload(client, "preview", h, response.content)
    assert (empty.status_code, empty.json()["code"]) == (422, "empty_file")


async def test_openapi_lists_the_import_routes(client: httpx.AsyncClient) -> None:
    schema = (await client.get("/openapi.json")).json()
    paths = schema["paths"]
    assert set(paths["/admin/imports"]) == {"get"}
    assert set(paths["/admin/imports/template"]) == {"get"}
    for route in ("/admin/imports/preview", "/admin/imports/apply"):
        operation = paths[route]["post"]
        content = operation["requestBody"]["content"]
        assert set(content) == {XLSX_CONTENT_TYPE, CSV_CONTENT_TYPE}
        assert content[CSV_CONTENT_TYPE]["schema"]["format"] == "binary"
        assert {"409", "413", "415", "422"} <= set(operation["responses"])
