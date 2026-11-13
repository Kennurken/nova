"""University structure: read endpoints and the few direct changes (B2, AS2)."""

from fastapi import APIRouter

from app.errors import ErrorBody

router = APIRouter(
    prefix="/structure",
    tags=["structure"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)
