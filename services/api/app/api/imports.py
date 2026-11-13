"""Structure import for the university admin: preview, apply, history (B2)."""

from fastapi import APIRouter

from app.errors import ErrorBody

router = APIRouter(
    prefix="/admin/imports",
    tags=["imports"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}},
)
