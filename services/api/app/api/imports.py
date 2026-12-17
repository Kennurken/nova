"""Structure import for the university admin: preview, apply, history (B2).

The file is the raw request body (no multipart), so the byte cap is exact. The role check
(`permit`) is a dependency and runs before a single body byte is read; the body is read
inside the handler with a hard limit, and parsing runs in a worker thread.

Neither file contents nor temporary passwords are ever logged. The passwords exist only
in the apply response, which is marked `Cache-Control: no-store`.
"""

import asyncio
import hashlib
import hmac
import uuid
from datetime import datetime
from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import Permission, permit
from app.auth.realm import ClientInfo
from app.db.session import allow_long_transaction
from app.errors import ApiError, ErrorBody, error_response
from app.settings import get_settings
from app.structure.imports.engine import Counts, ImportRejected, Preview, apply, preview
from app.structure.imports.files import (
    CSV_CONTENT_TYPE,
    XLSX_CONTENT_TYPE,
    parse_upload,
    read_limited,
)
from app.structure.imports.spec import ParsedFile
from app.structure.imports.template import build_template
from app.structure.models import StructureImport

router = APIRouter(
    prefix="/admin/imports",
    tags=["imports"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}},
)

Importer = Annotated[Principal, Depends(permit(Permission.STRUCTURE_IMPORT))]

MAX_ERRORS_SHOWN: Final = 500
TEMPLATE_NAME: Final = "nova-structure-template.xlsx"

_BINARY: Final = {"schema": {"type": "string", "format": "binary"}}
_UPLOAD: Final[dict[str, Any]] = {
    "requestBody": {
        "required": True,
        "description": "The file itself as the raw body: an .xlsx workbook or one .csv sheet",
        "content": {XLSX_CONTENT_TYPE: _BINARY, CSV_CONTENT_TYPE: _BINARY},
    }
}
_UPLOAD_ERRORS: Final[dict[int | str, dict[str, Any]]] = {
    status: {"model": ErrorBody} for status in (409, 413, 415, 422)
}

SheetParam = Annotated[
    str | None,
    Query(max_length=32, description="Template sheet of a CSV file (ignored for XLSX)"),
]


# --- schemas --------------------------------------------------------------------------


class RowErrorOut(BaseModel):
    sheet: str
    row: int
    column: str | None
    code: str


class CountsOut(BaseModel):
    created: int
    updated: int
    unchanged: int


class PreviewOut(BaseModel):
    sha256: str = Field(description="Pass it to apply: the admin applies exactly this file")
    format: str
    valid: bool
    error_count: int
    errors: list[RowErrorOut] = Field(description=f"At most {MAX_ERRORS_SHOWN} entries")
    errors_truncated: bool
    counts: dict[str, CountsOut]
    new_accounts: int


class CredentialOut(BaseModel):
    login: str
    full_name: str
    role: str
    temporary_password: str = Field(description="Shown once; the user must change it")


class AppliedOut(BaseModel):
    import_id: uuid.UUID
    counts: dict[str, CountsOut]
    credentials: list[CredentialOut]


class ImportOut(BaseModel):
    id: uuid.UUID
    occurred_at: datetime
    actor_id: uuid.UUID
    actor_login: str | None
    file_name: str | None
    file_format: str
    file_sha256: str
    counts: dict[str, Any]


def _counts_out(counts: dict[str, Counts]) -> dict[str, CountsOut]:
    return {
        sheet: CountsOut(created=c.created, updated=c.updated, unchanged=c.unchanged)
        for sheet, c in counts.items()
    }


def _preview_out(parsed: ParsedFile, result: Preview) -> PreviewOut:
    return PreviewOut(
        sha256=parsed.sha256,
        format=parsed.format,
        valid=not result.errors,
        error_count=len(result.errors),
        errors=[
            RowErrorOut(sheet=e.sheet, row=e.row, column=e.column, code=e.code)
            for e in result.errors[:MAX_ERRORS_SHOWN]
        ],
        errors_truncated=len(result.errors) > MAX_ERRORS_SHOWN,
        counts=_counts_out(result.counts),
        new_accounts=result.new_accounts,
    )


# --- the upload -----------------------------------------------------------------------


def _too_large(max_bytes: int) -> ApiError:
    return ApiError(413, "file_too_large", f"The file is larger than {max_bytes} bytes")


async def _read_body(request: Request) -> bytes:
    """The raw body, capped: a declared size over the limit fails at once, and the stream
    is always counted (the header is not trusted)."""
    max_bytes = get_settings().import_max_bytes
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > max_bytes:
        raise _too_large(max_bytes)
    return await read_limited(request.stream(), max_bytes)


async def _parse(request: Request, data: bytes, sheet: str | None) -> ParsedFile:
    return await asyncio.to_thread(
        parse_upload,
        data,
        content_type=request.headers.get("content-type"),
        sheet=sheet,
        max_rows=get_settings().import_max_rows_per_sheet,
    )


# --- routes ---------------------------------------------------------------------------


@router.post(
    "/preview",
    openapi_extra=_UPLOAD,
    responses=_UPLOAD_ERRORS,
    summary="Check a file: row errors and what an import would change. Writes nothing",
)
async def preview_import(
    admin: Importer, db: TenantSession, request: Request, sheet: SheetParam = None
) -> PreviewOut:
    parsed = await _parse(request, await _read_body(request), sheet)
    return _preview_out(parsed, await preview(db, parsed))


@router.post(
    "/apply",
    openapi_extra=_UPLOAD,
    response_model=AppliedOut,
    responses=_UPLOAD_ERRORS,
    summary="Apply a previewed file in one transaction; returns new temporary passwords once",
)
async def apply_import(
    admin: Importer,
    db: TenantSession,
    request: Request,
    response: Response,
    sha256: Annotated[
        str, Query(max_length=64, description="The sha256 the preview of this file returned")
    ],
    sheet: SheetParam = None,
    filename: Annotated[
        str | None, Query(max_length=255, description="Original file name, for the audit")
    ] = None,
) -> AppliedOut | JSONResponse:
    data = await _read_body(request)
    if not hmac.compare_digest(hashlib.sha256(data).hexdigest(), sha256.strip().lower()):
        raise ApiError(
            409, "preview_mismatch", "The file differs from the previewed one, preview it again"
        )
    parsed = await _parse(request, data, sheet)
    # The app role's 10 s idle limit would end the transaction while it hashes the
    # passwords of up to 2000 new accounts, and a second import of the university queues
    # on the first one's lock: both need more than an ordinary request (OPT-007).
    await allow_long_transaction(db)
    try:
        applied = await apply(
            db, parsed, actor=admin, client=ClientInfo.of(request), file_name=filename
        )
    except ImportRejected as rejected:
        details = _preview_out(parsed, rejected.preview).model_dump(mode="json")
        return error_response(
            422, "import_rejected", "The file has row errors, nothing was imported", details
        )
    response.headers["Cache-Control"] = "no-store"
    return AppliedOut(
        import_id=applied.import_id,
        counts=_counts_out(applied.counts),
        credentials=[
            CredentialOut(
                login=c.login,
                full_name=c.full_name,
                role=c.role,
                temporary_password=c.temporary_password,
            )
            for c in applied.credentials
        ],
    )


@router.get("", summary="Imports of my university, newest first")
async def list_imports(
    admin: Importer,
    db: TenantSession,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[ImportOut]:
    rows = await db.execute(
        select(StructureImport, User.login)
        .outerjoin(User, User.id == StructureImport.actor_id)
        .order_by(StructureImport.occurred_at.desc(), StructureImport.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return [
        ImportOut(
            id=record.id,
            occurred_at=record.occurred_at,
            actor_id=record.actor_id,
            actor_login=login,
            file_name=record.file_name,
            file_format=record.file_format,
            file_sha256=record.file_sha256,
            counts=record.counts,
        )
        for record, login in rows
    ]


@router.get(
    "/template",
    response_class=Response,
    responses={200: {"content": {XLSX_CONTENT_TYPE: _BINARY}}},
    summary="Download the empty import template (.xlsx)",
)
async def download_template(admin: Importer) -> Response:
    content = await asyncio.to_thread(build_template)
    return Response(
        content=content,
        media_type=XLSX_CONTENT_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{TEMPLATE_NAME}"'},
    )
