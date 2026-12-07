import logging
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app.db.guard import role_problems
from app.db.session import get_engine
from app.errors import ApiError, ErrorBody

router = APIRouter(tags=["health"])
logger = logging.getLogger("nova.api")


class HealthStatus(BaseModel):
    status: Literal["ok"] = "ok"


@router.get("/health", summary="Liveness: the process answers")
async def health() -> HealthStatus:
    return HealthStatus()


@router.get(
    "/health/ready",
    summary="Readiness: the database answers and the app role cannot bypass RLS",
    responses={503: {"model": ErrorBody}},
)
async def ready() -> HealthStatus:
    try:
        async with get_engine().connect() as conn:
            await conn.execute(text("SELECT 1"))
            problems = await role_problems(conn)
    except Exception as exc:
        logger.warning("readiness: database unavailable: %s", type(exc).__name__)
        raise ApiError(503, "database_unavailable", "Database is unavailable") from exc
    if problems:
        raise ApiError(503, "database_role_unsafe", "Database role may bypass tenant isolation")
    return HealthStatus()
