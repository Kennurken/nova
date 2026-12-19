"""AS2: authorization on every request.

Unit checks of the permission table, a walk over all routes that fails when someone adds
a route without an access declaration, and a sweep that the platform admin reaches no
tenant route.
"""

import re
import uuid
from collections.abc import AsyncIterator, Callable
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute, RouteContext, iter_route_contexts
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth import permissions
from app.auth.deps import CurrentUser, Principal, get_platform_admin, require_role, require_roles
from app.auth.permissions import GRANTS, Permission, allowed, permit
from app.auth.roles import UNIVERSITY_ROLES
from app.main import create_app
from app.security import ratelimit
from app.structure import scope
from tests.auth_helpers import Account, bearer, client_for, make_platform_admin, sign_in

# --- the permission table -------------------------------------------------------------


def test_every_permission_has_a_grant() -> None:
    assert set(GRANTS) == set(Permission)
    for permission, roles in GRANTS.items():
        assert roles, f"{permission} is granted to nobody"


def test_grants_and_relations_use_only_known_roles() -> None:
    known = set(UNIVERSITY_ROLES)
    for permission, roles in GRANTS.items():
        assert roles <= known, permission
    assert set(scope.RELATIONS) == known, "RELATIONS must cover every role, and only those"
    for role, relations in scope.RELATIONS.items():
        assert relations, f"{role} has no relation: it would see no rows at all"


def test_curator_assignment_permission_and_scope_agree() -> None:
    """A role that may call the endpoint must be able to reach some group, and the reverse."""
    holders = GRANTS[Permission.GROUP_CURATOR_ASSIGN]
    reaching = {
        role
        for role, relations in scope.RELATIONS.items()
        if relations & scope.CURATOR_ASSIGN_RELATIONS
    }
    assert holders == reaching


def holders(permission: Permission) -> list[str]:
    return [role for role in UNIVERSITY_ROLES if allowed(role, permission)]


def test_explicit_grants() -> None:
    assert holders(Permission.STRUCTURE_IMPORT) == ["university_admin"]
    assert holders(Permission.LESSONS_DELETE) == ["university_admin"]
    assert not allowed("rectorate", Permission.STRUCTURE_IMPORT)
    assert not allowed("dean_office", Permission.LESSONS_DELETE)
    assert holders(Permission.GROUP_CURATOR_ASSIGN) == [
        "dean_office",
        "rectorate",
        "university_admin",
    ]
    for permission in (
        Permission.DIRECTORY_READ,
        Permission.GROUPS_READ,
        Permission.SUBJECTS_READ,
        Permission.LESSONS_READ,
    ):
        assert holders(permission) == list(UNIVERSITY_ROLES), permission
    assert holders(Permission.GRADES_READ) == list(UNIVERSITY_ROLES)
    assert holders(Permission.GRADES_WRITE) == [
        "teacher",
        "curator",
        "dean_office",
        "university_admin",
    ]
    assert holders(Permission.GRADES_CHAIN_VERIFY) == ["rectorate", "university_admin"]
    assert holders(Permission.STUDENTS_SEARCH) == [
        "curator",
        "dean_office",
        "rectorate",
        "university_admin",
    ]
    assert holders(Permission.RATING_READ) == list(UNIVERSITY_ROLES)
    assert holders(Permission.DEPARTMENT_BEST_READ) == [
        "teacher",
        "dean_office",
        "rectorate",
        "university_admin",
    ]
    assert holders(Permission.SHOP_USE) == ["student", "group_leader"]
    assert holders(Permission.HELP_USE) == ["student", "group_leader"]
    assert holders(Permission.HELP_GROUP_READ) == [
        "teacher",
        "curator",
        "dean_office",
        "rectorate",
        "university_admin",
    ]
    assert holders(Permission.HELP_REVOKE) == ["teacher", "curator", "university_admin"]
    assert holders(Permission.MAP_EDIT) == ["university_admin"]
    assert not allowed("platform_admin", Permission.DIRECTORY_READ)
    assert not allowed("", Permission.DIRECTORY_READ)


# --- every route declares who may call it ---------------------------------------------

PUBLIC_EXACT = frozenset({"/health", "/health/ready", "/openapi.json", "/docs", "/redoc"})
PUBLIC_PREFIXES = ("/auth/", "/docs/", "/public/")


def is_public(path: str | None) -> bool:
    return path is not None and (path in PUBLIC_EXACT or path.startswith(PUBLIC_PREFIXES))


def calls(dependant: Dependant) -> list[Callable[..., Any]]:
    found: list[Callable[..., Any]] = []
    for sub in dependant.dependencies:
        if sub.call is not None:
            found.append(sub.call)
        found.extend(calls(sub))
    return found


def is_permit(call: Callable[..., Any]) -> bool:
    return hasattr(call, permissions.PERMISSION_ATTR)


def is_access_check(call: Callable[..., Any]) -> bool:
    return (
        is_permit(call)
        or call is get_platform_admin
        or getattr(call, "__qualname__", "").startswith(("require_role.", "require_roles."))
    )


def api_routes(app: FastAPI) -> list[RouteContext]:
    """API routes with the dependencies they inherit from their routers.

    FastAPI keeps included routers lazy, so `app.routes` alone does not list them.
    """
    return [r for r in iter_route_contexts(app.routes) if isinstance(r.original_route, APIRoute)]


def unprotected(app: FastAPI) -> list[str]:
    return [
        f"{sorted(route.methods or [])} {route.path}"
        for route in api_routes(app)
        if not is_public(route.path)
        and not any(is_access_check(call) for call in calls(route.dependant))
    ]


def test_no_route_is_left_without_an_access_check() -> None:
    assert api_routes(create_app()), "no routes found: the walk would prove nothing"
    missing = unprotected(create_app())
    assert not missing, f"routes without permit/require_role/get_platform_admin: {missing}"


def test_structure_routes_use_permit() -> None:
    structure = [r for r in api_routes(create_app()) if (r.path or "").startswith("/structure")]
    assert len(structure) >= 13
    for route in structure:
        assert any(is_permit(call) for call in calls(route.dependant)), route.path


def test_the_route_walk_catches_an_unprotected_route() -> None:
    """The checker itself: it must flag bad routes and accept every kind of guard."""
    app = FastAPI()

    @app.get("/open")
    async def open_route() -> None: ...

    @app.get("/only-signed-in")
    async def only_signed_in(user: CurrentUser) -> None:  # authenticated, but no permission
        ...

    @app.get("/permit")
    async def with_permit(
        user: Annotated[Principal, Depends(permit(Permission.DIRECTORY_READ))],
    ) -> None: ...

    @app.get("/role")
    async def with_role(user: Annotated[Principal, Depends(require_role("teacher"))]) -> None: ...

    @app.get("/roles")
    async def with_roles(
        user: Annotated[Principal, Depends(require_roles("teacher", "curator"))],
    ) -> None: ...

    @app.get("/platform")
    async def with_platform(user: Annotated[Principal, Depends(get_platform_admin)]) -> None: ...

    @app.get("/auth/anything")
    async def public_auth() -> None: ...

    assert sorted(unprotected(app)) == ["['GET'] /only-signed-in", "['GET'] /open"]


# --- the platform admin reaches no tenant route ---------------------------------------

TENANT_PREFIXES = ("/structure", "/admin", "/grades", "/students")


def tenant_routes() -> list[tuple[str, str]]:
    return sorted(
        (method, route.path)
        for route in api_routes(create_app())
        if route.path is not None and route.path.startswith(TENANT_PREFIXES)
        for method in (route.methods or set()) - {"HEAD", "OPTIONS"}
    )


def test_the_sweep_sees_the_known_routes() -> None:
    swept = set(tenant_routes())
    assert ("GET", "/structure/groups/{group_id}") in swept
    assert ("PUT", "/structure/groups/{group_id}/curator") in swept
    assert ("DELETE", "/structure/lessons/{lesson_id}") in swept
    assert ("GET", "/admin/users") in swept
    assert ("PUT", "/grades/{student_id}/lessons/{lesson_id}") in swept
    assert ("GET", "/grades/chain") in swept
    assert ("GET", "/students/{student_id}") in swept
    assert len(swept) >= 22


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


@pytest.fixture(scope="module")
async def platform_admin(app_engine: AsyncEngine) -> Account:
    return await make_platform_admin(app_engine)


_TOKENS: dict[uuid.UUID, dict[str, Any]] = {}


@pytest.mark.parametrize(("method", "path"), tenant_routes())
async def test_platform_admin_is_forbidden_everywhere(
    client: httpx.AsyncClient, platform_admin: Account, method: str, path: str
) -> None:
    if platform_admin.id not in _TOKENS:  # one TOTP code per sign-in, so sign in once
        _TOKENS[platform_admin.id] = await sign_in(client, platform_admin)
    url = re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), path)
    body: dict[str, Any] | None = {} if method in {"POST", "PUT", "PATCH", "DELETE"} else None
    response = await client.request(
        method, url, json=body, headers=bearer(_TOKENS[platform_admin.id])
    )
    assert response.status_code == 403, (method, path, response.text)
    assert response.json()["code"] == "forbidden"
