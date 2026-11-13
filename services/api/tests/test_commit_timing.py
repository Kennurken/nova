"""The tenant session commits before the response is built.

With FastAPI's default dependency scope the commit would run after a 2xx was already
sent, so a failed commit would be invisible to the client.
"""

import uuid

import httpx
from fastapi import FastAPI
from sqlalchemy import func, select

from app.db.models import Building
from app.db.session import TenantSession, get_current_university_id
from app.main import create_app
from tests.conftest import Tenants


def _app(university_id: uuid.UUID) -> FastAPI:
    app = create_app()

    @app.post("/_test/buildings/{name}")
    async def add(name: str, session: TenantSession) -> dict[str, str]:
        session.add(Building(name=name))  # flushed only at commit
        return {"status": "created"}

    @app.get("/_test/buildings/{name}")
    async def count(name: str, session: TenantSession) -> int:
        stmt = select(func.count()).select_from(Building).where(Building.name == name)
        return int((await session.execute(stmt)).scalar_one())

    async def auth() -> uuid.UUID:
        return university_id

    app.dependency_overrides[get_current_university_id] = auth
    return app


async def _client(app: FastAPI) -> httpx.AsyncClient:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def test_failed_commit_is_an_error_not_2xx(
    tenants: Tenants, reset_app_singletons: None
) -> None:
    async with await _client(_app(tenants.a)) as client:
        # "Main A" already exists: the unique constraint fails at commit time.
        response = await client.post("/_test/buildings/Main A")
        assert response.status_code == 500
        assert response.json() == {"message": "Internal server error", "code": "internal_error"}
        assert (await client.get("/_test/buildings/Main A")).json() == 1


async def test_successful_request_is_committed(
    tenants: Tenants, reset_app_singletons: None
) -> None:
    name = f"Annex {uuid.uuid4().hex[:6]}"
    async with await _client(_app(tenants.a)) as client:
        assert (await client.post(f"/_test/buildings/{name}")).status_code == 200
        assert (await client.get(f"/_test/buildings/{name}")).json() == 1
