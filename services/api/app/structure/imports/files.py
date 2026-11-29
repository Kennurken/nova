"""Safe, bounded parsing of an uploaded import file (XLSX or CSV) into a `ParsedFile`.

The file comes from a user and is never trusted: nothing in it is executed or evaluated
(formulas are rejected, not computed), the archive is checked before openpyxl sees it,
and every loop has a hard bound so a hostile file cannot eat memory or time.

Only cell *text* ends up in the result. Error messages name sheets and columns, never
the contents of cells.
"""

import csv
import datetime
import hashlib
import io
import zipfile
from collections.abc import AsyncIterator, Iterable, Iterator, Sequence
from typing import Any, Final

import openpyxl

from app.errors import ApiError
from app.structure.imports.spec import (
    FILE_ERROR_CODES,
    FORMULA_PREFIXES,
    MAX_COLUMNS,
    MAX_SHEETS,
    MAX_UNCOMPRESSED_BYTES,
    MAX_ZIP_ENTRIES,
    SHEETS,
    SHEETS_BY_NAME,
    FileFormat,
    ParsedFile,
    Row,
    RowError,
    Sheet,
)

XLSX_CONTENT_TYPE: Final = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CSV_CONTENT_TYPE: Final = "text/csv"

_ZIP_MAGIC: Final = b"PK\x03\x04"
_CONTENT_TYPES_MAX: Final = 1024 * 1024
_NAMES_IN_MESSAGE: Final = 10
_NAME_CHARS_IN_MESSAGE: Final = 40

# One cell as read from either format: the raw value and "the file marks it as a formula".
_Cell = tuple[object, bool]


def _fail(code: str, message: str) -> ApiError:
    return ApiError(FILE_ERROR_CODES[code], code, message)


def _names(names: Iterable[str]) -> str:
    """Column names for an error message: capped, so a hostile header stays small."""
    shown = [name[:_NAME_CHARS_IN_MESSAGE] for name in list(names)[:_NAMES_IN_MESSAGE]]
    return ", ".join(shown)


async def read_limited(chunks: AsyncIterator[bytes], max_bytes: int) -> bytes:
    """Collect a request body; fail as soon as more than `max_bytes` arrived, without
    reading the rest."""
    parts: list[bytes] = []
    total = 0
    async for chunk in chunks:
        total += len(chunk)
        if total > max_bytes:
            raise _fail("file_too_large", f"The file is larger than {max_bytes} bytes")
        parts.append(chunk)
    return b"".join(parts)


def parse_upload(
    data: bytes, *, content_type: str | None, sheet: str | None, max_rows: int
) -> ParsedFile:
    """Turn an uploaded file into rows of text. Synchronous and CPU-bound: run it in a thread.

    `sheet` names the template sheet of a CSV file (required there). For XLSX it is
    ignored: the sheets are told apart by their titles.
    """
    kind = _detect_format(data, content_type)
    if kind == "xlsx":
        sheets, errors = _parse_xlsx(data, max_rows)
    else:
        sheets, errors = _parse_csv(data, sheet, max_rows)
    if not any(sheets.values()):
        raise _fail("empty_file", "The file has no data rows")
    return ParsedFile(
        format=kind,
        sha256=hashlib.sha256(data).hexdigest(),
        sheets=sheets,
        errors=errors,
    )


# --- type detection ---------------------------------------------------------------


def _detect_format(data: bytes, content_type: str | None) -> FileFormat:
    declared = (content_type or "").split(";", 1)[0].strip().lower()
    unsupported = _fail("unsupported_file_type", "Only .xlsx and .csv files are accepted")
    if declared == XLSX_CONTENT_TYPE:
        if not data.startswith(_ZIP_MAGIC):
            raise unsupported
        return "xlsx"
    if declared == CSV_CONTENT_TYPE:
        if data.startswith(_ZIP_MAGIC) or b"\x00" in data:
            raise unsupported
        return "csv"
    raise unsupported


# --- XLSX -------------------------------------------------------------------------


def _check_archive(data: bytes) -> None:
    """Look inside the zip before openpyxl does: size bombs, encryption, macros.

    The declared sizes can be trusted as limits: `zipfile` never yields more bytes than
    an entry declares."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                raise _fail("invalid_file", "The workbook archive has too many entries")
            if sum(info.file_size for info in infos) > MAX_UNCOMPRESSED_BYTES:
                raise _fail("invalid_file", "The workbook is too large when unpacked")
            if any(info.flag_bits & 0x1 for info in infos):
                raise _fail("invalid_file", "Encrypted workbooks are not accepted")
            if any(info.filename.lower().endswith("vbaproject.bin") for info in infos):
                raise _fail("macros_not_allowed", "Workbooks with macros are not accepted")
            names = {info.filename for info in infos}
            if "[Content_Types].xml" not in names:
                raise _fail("invalid_file", "The file is not a valid workbook")
            with archive.open("[Content_Types].xml") as stream:
                content_types = stream.read(_CONTENT_TYPES_MAX + 1)
            if len(content_types) > _CONTENT_TYPES_MAX:
                raise _fail("invalid_file", "The file is not a valid workbook")
            if b"macroEnabled" in content_types:
                raise _fail("macros_not_allowed", "Workbooks with macros are not accepted")
    except zipfile.BadZipFile as exc:
        raise _fail("invalid_file", "The workbook archive is broken") from exc
    except (OSError, EOFError, NotImplementedError, RuntimeError, ValueError) as exc:
        # Truncated or exotic compression, encrypted members, odd headers.
        raise _fail("invalid_file", "The workbook archive is broken") from exc


def _xlsx_rows(worksheet: Any) -> Iterator[list[_Cell]]:
    """Rows of one sheet with a hard width bound: the declared dimensions are not trusted."""
    for row in worksheet.iter_rows(max_col=MAX_COLUMNS + 1):
        yield [(cell.value, cell.data_type == "f") for cell in row]


def _parse_xlsx(data: bytes, max_rows: int) -> tuple[dict[str, list[Row]], list[RowError]]:
    _check_archive(data)
    try:
        workbook = openpyxl.load_workbook(
            io.BytesIO(data), read_only=True, data_only=False, keep_links=False
        )
    except Exception as exc:  # openpyxl raises many types on malformed input
        raise _fail("invalid_file", "The workbook cannot be read") from exc
    try:
        if len(workbook.sheetnames) > MAX_SHEETS:
            raise _fail("invalid_file", "The workbook has too many sheets")
        selected: dict[str, Any] = {}
        for candidate in workbook.worksheets:
            title = str(candidate.title).strip().lower()
            if title.startswith("_"):
                continue  # notes for humans
            if title not in SHEETS_BY_NAME:
                raise _fail("unknown_sheet", f"Unknown sheet: {title[:_NAME_CHARS_IN_MESSAGE]}")
            if title in selected:
                raise _fail("duplicate_sheet", f"Sheet appears twice: {title}")
            selected[title] = candidate
        sheets: dict[str, list[Row]] = {}
        errors: list[RowError] = []
        for template in SHEETS:
            worksheet = selected.get(template.name)
            if worksheet is None:
                continue
            try:
                rows = _read_sheet(template, _xlsx_rows(worksheet), max_rows, errors)
            except ApiError:
                raise
            except Exception as exc:  # the sheet XML is read lazily, so it fails here
                raise _fail("invalid_file", "The workbook cannot be read") from exc
            if rows is not None:
                sheets[template.name] = rows
        return sheets, errors
    finally:
        workbook.close()


# --- CSV --------------------------------------------------------------------------


def _parse_csv(
    data: bytes, sheet: str | None, max_rows: int
) -> tuple[dict[str, list[Row]], list[RowError]]:
    name = (sheet or "").strip().lower()
    template = SHEETS_BY_NAME.get(name)
    if template is None:
        raise _fail("unknown_sheet", "A CSV file needs the name of a template sheet")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise _fail("invalid_file", "The file is not valid UTF-8") from exc
    header_line = text.split("\n", 1)[0]
    delimiter = ";" if header_line.count(";") > header_line.count(",") else ","
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    errors: list[RowError] = []
    try:
        rows = _read_sheet(template, _csv_rows(reader), max_rows, errors)
    except csv.Error as exc:
        raise _fail("invalid_file", "The CSV file is malformed") from exc
    return ({template.name: rows} if rows is not None else {}), errors


def _csv_rows(reader: Iterable[list[str]]) -> Iterator[list[_Cell]]:
    for row in reader:
        yield [(value, False) for value in row]


# --- shared: header, rows, cells ----------------------------------------------------


def _read_sheet(
    template: Sheet, rows: Iterator[Sequence[_Cell]], max_rows: int, errors: list[RowError]
) -> list[Row] | None:
    """Parse one sheet. `None` means the sheet is completely blank (treated as absent)."""
    scan_limit = 2 * max_rows + 100  # a sheet of endless empty rows must not be walked
    header: list[str] | None = None
    result: list[Row] = []
    for number, raw in enumerate(rows, start=1):
        if number > scan_limit:
            raise _fail("too_many_rows", f"Sheet {template.name} has too many rows")
        if number == 1:
            if not _is_empty(raw):
                header = _parse_header(raw, template)
            continue
        if _is_empty(raw):
            continue
        if header is None:
            raise _fail("missing_columns", f"Missing columns: {_names(template.required_columns)}")
        if len(result) >= max_rows:
            raise _fail("too_many_rows", f"Sheet {template.name} has more than {max_rows} rows")
        result.append(_data_row(template, header, raw, number, errors))
    return result if header is not None else None


def _is_empty(row: Sequence[_Cell]) -> bool:
    return all(not is_formula and _text(value) == "" for value, is_formula in row)


def _parse_header(raw: Sequence[_Cell], template: Sheet) -> list[str]:
    names = [_text(value).lower() for value, _ in raw]
    while names and not names[-1]:
        names.pop()
    if len(names) > MAX_COLUMNS:
        raise _fail("too_many_columns", "The header row has too many columns")
    if "" in names:
        raise _fail("invalid_file", "The header row has an empty column name")
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise _fail("invalid_file", f"Duplicate columns: {_names(duplicates)}")
    unknown = [name for name in names if name not in template.column_names]
    if unknown:
        raise _fail("unknown_columns", f"Unknown columns: {_names(unknown)}")
    missing = [name for name in template.required_columns if name not in names]
    if missing:
        raise _fail("missing_columns", f"Missing columns: {_names(missing)}")
    return names


def _data_row(
    template: Sheet,
    header: list[str],
    raw: Sequence[_Cell],
    number: int,
    errors: list[RowError],
) -> Row:
    if not _is_empty(raw[len(header) :]):
        raise _fail("too_many_columns", f"Row {number} has data beyond the header columns")
    cells = {name: raw[i] if i < len(raw) else (None, False) for i, name in enumerate(header)}
    values: dict[str, str] = {}
    for column in template.columns:
        value, is_formula = cells.get(column.name, (None, False))
        text = _text(value)
        if is_formula or _is_formula(value, text):
            errors.append(RowError(template.name, number, column.name, "formula_not_allowed"))
            text = ""
        elif len(text) > column.max_length:
            errors.append(RowError(template.name, number, column.name, "too_long"))
            text = ""
        values[column.name] = text
    return Row(number, values)


def _is_formula(value: object, text: str) -> bool:
    """Text that a spreadsheet would run as a formula; checked before and after stripping."""
    return isinstance(value, str) and (
        value.startswith(FORMULA_PREFIXES) or text.startswith(FORMULA_PREFIXES)
    )


def _text(value: object) -> str:
    """A cell as stripped text. Numbers and dates get a stable, locale-free form."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer() and abs(value) < 1e15:
            return str(int(value))
        return repr(value)
    if isinstance(value, datetime.time):
        return value.strftime("%H:%M")
    if isinstance(value, datetime.datetime | datetime.date):
        return value.isoformat()
    if isinstance(value, datetime.timedelta):  # a [h]:mm cell comes back as a duration
        minutes, seconds = divmod(int(value.total_seconds()), 60)
        if value >= datetime.timedelta(0) and seconds == 0:
            return f"{minutes // 60:02d}:{minutes % 60:02d}"
    return str(value).strip()
