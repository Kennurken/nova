"""HTTP surface: health checks, structured errors, the request-scoped tenant."""

import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel
from sqlalchemy import select

from app.db.models import Building
from app.db.session import TenantSession, get_current_university_id
from app.main import UnsafeDatabaseRoleError, check_database_role, create_app
from tests.conftest import Db, Tenants, _reset_app_singletons


class Payload(BaseModel):
    count: int


def build_app() -> FastAPI:
    app = create_app()

    @app.get("/_test/buildings")
    async def list_buildings(session: TenantSession) -> list[str]:
        rows = await session.execute(select(Building.name).order_by(Building.name))
        return list(rows.scalars())

    @app.post("/_test/echo")
    async def echo(payload: Payload) -> Payload:
        return payload

    @app.get("/_test/boom")
    async def boom() -> None:
        raise RuntimeError("secret internals")

    return app


@pytest.fixture
def app(database: Db, reset_app_singletons: None) -> FastAPI:
    return build_app()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_health(client: httpx.AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


async def test_ready_with_app_role(client: httpx.AsyncClient) -> None:
    response = await client.get("/health/ready")
    assert response.status_code == 200, response.text
    assert response.json() == {"status": "ok"}


async def test_ready_refuses_privileged_role(
    client: httpx.AsyncClient, database: Db, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", database.owner_url)
    response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {
        "message": "Database role may bypass tenant isolation",
        "code": "database_role_unsafe",
    }


async def test_ready_reports_database_down(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql://nobody:nothing@127.0.0.1:1/none")
    response = await client.get("/health/ready")
    assert response.status_code == 503
    assert response.json()["code"] == "database_unavailable"


async def test_startup_refuses_privileged_role(
    app: FastAPI, database: Db, monkeypatch: pytest.MonkeyPatch
) -> None:
    await check_database_role()  # app role: fine
    monkeypatch.setenv("DATABASE_URL", database.owner_url)
    await _reset_app_singletons()
    with pytest.raises(UnsafeDatabaseRoleError, match="owns tables"):
        await check_database_role()


async def test_not_found_is_structured(client: httpx.AsyncClient) -> None:
    response = await client.get("/nope")
    assert response.status_code == 404
    assert response.json() == {"message": "Not Found", "code": "not_found"}


async def test_validation_error_is_structured(client: httpx.AsyncClient) -> None:
    response = await client.post("/_test/echo", json={"count": "many"})
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error"
    assert body["message"] == "Request validation failed"
    assert body["details"][0]["loc"] == ["body", "count"]


async def test_unhandled_error_hides_internals(client: httpx.AsyncClient) -> None:
    response = await client.get("/_test/boom")
    assert response.status_code == 500
    assert response.json() == {"message": "Internal server error", "code": "internal_error"}


async def test_tenant_endpoint_fails_closed_without_auth(client: httpx.AsyncClient) -> None:
    response = await client.get("/_test/buildings")
    assert response.status_code == 401
    assert response.json() == {"message": "Authentication required", "code": "unauthenticated"}


async def test_tenant_endpoint_sees_only_callers_university(
    app: FastAPI, client: httpx.AsyncClient, tenants: Tenants
) -> None:
    current: dict[str, uuid.UUID] = {}

    async def fake_auth() -> uuid.UUID:
        return current["id"]

    app.dependency_overrides[get_current_university_id] = fake_auth
    current["id"] = tenants.a
    names_a = (await client.get("/_test/buildings")).json()
    current["id"] = tenants.b
    names_b = (await client.get("/_test/buildings")).json()
    assert "Main A" in names_a
    assert "Main B" not in names_a
    assert "Main B" in names_b
    assert "Main A" not in names_b


async def test_openapi_is_served(client: httpx.AsyncClient) -> None:
    response = await client.get("/openapi.json")
    assert response.status_code == 200
    spec = response.json()
    assert "/health" in spec["paths"]
    assert "/health/ready" in spec["paths"]
