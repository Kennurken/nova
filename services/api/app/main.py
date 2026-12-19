import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.bookings import router as bookings_router
from app.api.floor_plans import router as floor_plans_router
from app.api.forecast import router as forecast_router
from app.api.grades import router as grades_router
from app.api.health import router as health_router
from app.api.help import router as help_router
from app.api.imports import router as imports_router
from app.api.leads import router as leads_router
from app.api.platform import router as platform_router
from app.api.profiles import router as profiles_router
from app.api.ratings import router as ratings_router
from app.api.shop import router as shop_router
from app.api.structure import router as structure_router
from app.api.students import router as students_router
from app.db.guard import role_problems
from app.db.session import get_engine
from app.errors import install_error_handlers
from app.security import passwords
from app.security.cors import install_cors
from app.security.tokens import signing_key
from app.settings import Settings

logger = logging.getLogger("nova.api")


class UnsafeDatabaseRoleError(RuntimeError):
    pass


async def check_database_role() -> None:
    """Stop startup if DATABASE_URL points at a role that bypasses RLS.

    An unreachable database does not block startup: liveness keeps answering and
    readiness reports the outage.
    """
    try:
        async with get_engine().connect() as conn:
            problems = await role_problems(conn)
    except Exception as exc:
        logger.warning("startup: database check skipped: %s", type(exc).__name__)
        return
    if problems:
        raise UnsafeDatabaseRoleError(
            "DATABASE_URL role " + ", ".join(problems) + "; use the application role"
        )


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    signing_key()  # refuse to start without a strong JWT_SIGNING_KEY
    passwords.warm_up()
    await check_database_role()
    yield
    await get_engine().dispose()


def create_app() -> FastAPI:
    app = FastAPI(title="Nova API", version="0.1.0", lifespan=lifespan)
    install_error_handlers(app)
    # A fresh read, not get_settings(): building the app must not pin the cached settings
    # (the engine and Redis read them lazily, per process).
    install_cors(app, Settings().allowed_origins)
    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(admin_router)
    app.include_router(platform_router)
    app.include_router(structure_router)
    app.include_router(floor_plans_router)
    app.include_router(imports_router)
    app.include_router(grades_router)
    app.include_router(leads_router)
    app.include_router(students_router)
    app.include_router(profiles_router)
    app.include_router(ratings_router)
    app.include_router(bookings_router)
    app.include_router(forecast_router)
    app.include_router(shop_router)
    app.include_router(help_router)
    return app


app = create_app()
