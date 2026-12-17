"""Parsing of uploaded import files (B2): no database needed."""

import datetime
import hashlib
import io
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from app.errors import ApiError
from app.structure.imports import spec
from app.structure.imports.files import (
    CSV_CONTENT_TYPE,
    XLSX_CONTENT_TYPE,
    parse_upload,
    read_limited,
)
from app.structure.imports.spec import ParsedFile, RowError
from app.structure.imports.template import build_template
from tests.import_files_helpers import SAMPLE, csv_bytes, xlsx_bytes

DATA = Path(__file__).parent / "data"
STUDENTS_HEADER: list[object] = ["login", "full_name", "group_code"]
STUDENT: list[object] = ["student.001", "Student Sample One", "CS-21"]


def parse_xlsx(
    sheets: dict[str, list[list[object]]], max_rows: int = 100, data: bytes | None = None
) -> ParsedFile:
    return parse_upload(
        data if data is not None else xlsx_bytes(sheets),
        content_type=XLSX_CONTENT_TYPE,
        sheet=None,
        max_rows=max_rows,
    )


def parse_csv(data: bytes, sheet: str | None = "students", max_rows: int = 100) -> ParsedFile:
    return parse_upload(data, content_type=CSV_CONTENT_TYPE, sheet=sheet, max_rows=max_rows)


def failure(code: str, **kwargs: object) -> ApiError:
    """Run `parse_upload` expecting a whole-file error and check its status."""
    args = {"content_type": XLSX_CONTENT_TYPE, "sheet": None, "max_rows": 100, **kwargs}
    with pytest.raises(ApiError) as err:
        parse_upload(**args)  # type: ignore[arg-type]
    assert err.value.code == code
    assert err.value.status_code == spec.FILE_ERROR_CODES[code]
    return err.value


def make_zip(entries: dict[str, bytes], *, flag_bits: int = 0) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in entries.items():
            info = zipfile.ZipInfo(name)
            info.flag_bits = flag_bits
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, content)
    return buffer.getvalue()


def inject(xlsx: bytes, extra: dict[str, bytes]) -> bytes:
    """A valid workbook with extra archive members (and the content types rewritten)."""
    with zipfile.ZipFile(io.BytesIO(xlsx)) as source:
        entries = {name: source.read(name) for name in source.namelist()}
    entries.update(extra)
    return make_zip(entries)


# --- happy paths --------------------------------------------------------------------


def test_sample_xlsx_parses_without_errors() -> None:
    data = xlsx_bytes(SAMPLE)
    parsed = parse_xlsx({}, data=data)
    assert parsed.format == "xlsx"
    assert parsed.sha256 == hashlib.sha256(data).hexdigest()
    assert parsed.errors == []
    assert list(parsed.sheets) == [s.name for s in spec.SHEETS]  # template order
    assert [r.number for r in parsed.sheets["students"]] == [2, 3, 4, 5, 6, 7]
    first = parsed.sheets["lessons"][0].values
    assert first["starts_at"] == "09:00"
    assert first["week_parity"] == ""


def test_committed_samples_match_sample_and_have_no_errors() -> None:
    parsed = parse_upload(
        (DATA / "structure_sample.xlsx").read_bytes(),
        content_type=XLSX_CONTENT_TYPE,
        sheet=None,
        max_rows=100,
    )
    assert parsed.errors == []
    for name, table in SAMPLE.items():
        header = [str(c) for c in table[0]]
        assert [[r.values[c] for c in header] for r in parsed.sheets[name]] == table[1:]
    students = parse_csv((DATA / "structure_sample_students.csv").read_bytes())
    assert students.errors == []
    assert students.sheets["students"] == parsed.sheets["students"]


@pytest.mark.parametrize(
    ("delimiter", "bom"), [(",", False), (";", False), (",", True), (";", True)]
)
def test_csv_delimiters_and_bom(delimiter: str, bom: bool) -> None:
    rows = [[str(c) for c in SAMPLE["students"][0]]]
    rows += [[str(c) for c in r] for r in SAMPLE["students"][1:]]
    data = csv_bytes(rows, delimiter)
    parsed = parse_csv(b"\xef\xbb\xbf" + data if bom else data)
    assert parsed.format == "csv"
    assert parsed.errors == []
    assert list(parsed.sheets) == ["students"]
    assert len(parsed.sheets["students"]) == 6
    assert parsed.sheets["students"][0].values["login"] == "student.001"  # BOM not in the header


def test_csv_content_type_parameters_and_case() -> None:
    data = csv_bytes([["login", "full_name", "group_code"], ["a1", "Name", "G"]])
    for declared in ("text/csv; charset=utf-8", "TEXT/CSV", " text/csv ;x=y"):
        parsed = parse_upload(data, content_type=declared, sheet="Students ", max_rows=10)
        assert len(parsed.sheets["students"]) == 1


def test_xlsx_ignores_the_sheet_argument() -> None:
    data = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    parsed = parse_upload(data, content_type=XLSX_CONTENT_TYPE, sheet="faculties", max_rows=10)
    assert list(parsed.sheets) == ["students"]


def test_header_only_sheet_is_present_and_empty() -> None:
    parsed = parse_xlsx(
        {"faculties": [["code", "name"]], "students": [STUDENTS_HEADER, STUDENT]},
    )
    assert parsed.sheets["faculties"] == []
    assert len(parsed.sheets["students"]) == 1


def test_sheet_titles_and_headers_are_normalised() -> None:
    parsed = parse_xlsx({" Students ": [[" Login ", "FULL_NAME", "Group_Code "], STUDENT]})
    assert parsed.sheets["students"][0].values == {
        "login": "student.001",
        "full_name": "Student Sample One",
        "group_code": "CS-21",
    }


def test_trailing_empty_header_cells_are_dropped() -> None:
    parsed = parse_xlsx({"students": [[*STUDENTS_HEADER, None, ""], STUDENT]})
    assert len(parsed.sheets["students"]) == 1


def test_optional_column_may_be_absent() -> None:
    parsed = parse_xlsx({"groups": [["code", "department_code"], ["CS-21", "FIT-CS"]]})
    assert parsed.sheets["groups"][0].values == {
        "code": "CS-21",
        "department_code": "FIT-CS",
        "curator_login": "",
        "admission_year": "",
    }


def test_notes_sheets_are_ignored() -> None:
    parsed = parse_xlsx(
        {"_notes": [["anything =1+1"]], "_Readme": [["x"]], "students": [STUDENTS_HEADER, STUDENT]}
    )
    assert list(parsed.sheets) == ["students"]
    assert parsed.errors == []


# --- read_limited -------------------------------------------------------------------


async def test_read_limited_collects_a_body() -> None:
    async def body() -> AsyncIterator[bytes]:
        yield b"ab"
        yield b"cd"

    assert await read_limited(body(), 4) == b"abcd"


async def test_read_limited_stops_reading_early() -> None:
    sent: list[int] = []

    async def body() -> AsyncIterator[bytes]:
        for i in range(1000):
            sent.append(i)
            yield b"x" * 10

    with pytest.raises(ApiError) as err:
        await read_limited(body(), 25)
    assert (err.value.status_code, err.value.code) == (413, "file_too_large")
    assert len(sent) == 3  # the third chunk crossed the limit; nothing more was pulled


# --- content type and content -------------------------------------------------------


@pytest.mark.parametrize(
    "declared", [None, "", "text/plain", "application/json", "application/pdf"]
)
def test_other_content_types_are_rejected(declared: str | None) -> None:
    failure(
        "unsupported_file_type",
        data=csv_bytes([["login", "full_name", "group_code"], ["a1", "n", "g"]]),
        content_type=declared,
        sheet="students",
    )


def test_xlsx_sent_as_csv_is_rejected() -> None:
    data = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    failure("unsupported_file_type", data=data, content_type=CSV_CONTENT_TYPE, sheet="students")


def test_csv_sent_as_xlsx_is_rejected() -> None:
    data = csv_bytes([["login", "full_name", "group_code"], ["a1", "n", "g"]])
    failure("unsupported_file_type", data=data, content_type=XLSX_CONTENT_TYPE)


def test_old_xls_is_rejected() -> None:
    legacy = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64
    failure("unsupported_file_type", data=legacy, content_type="application/vnd.ms-excel")
    failure("unsupported_file_type", data=legacy, content_type=XLSX_CONTENT_TYPE)


def test_csv_with_nul_byte_is_rejected() -> None:
    failure("unsupported_file_type", data=b"login\x00,x\n", content_type=CSV_CONTENT_TYPE)


def test_csv_that_is_not_utf8() -> None:
    data = "login,full_name,group_code\na1,Имя,G\n".encode("cp1251")
    failure("invalid_file", data=data, content_type=CSV_CONTENT_TYPE, sheet="students")


def test_csv_unicode_survives() -> None:
    data = "login,full_name,group_code\na1,Айгерім Тестова,ИВТ-21\n".encode()
    assert parse_csv(data).sheets["students"][0].values["full_name"] == "Айгерім Тестова"


def test_unbalanced_quote_is_invalid_file() -> None:
    failure("invalid_file", data=b'login,full_name,group_code\na1,"oops,G\n', sheet="students",
            content_type=CSV_CONTENT_TYPE)  # fmt: skip


# --- xlsx archive checks ------------------------------------------------------------


def test_garbage_after_zip_magic() -> None:
    failure("invalid_file", data=b"PK\x03\x04" + b"garbage" * 100)


def test_truncated_workbook() -> None:
    data = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    failure("invalid_file", data=data[: len(data) // 2])


def test_zip_that_is_not_a_workbook() -> None:
    failure("invalid_file", data=make_zip({"readme.txt": b"hi"}))
    failure("invalid_file", data=make_zip({"[Content_Types].xml": b"<Types/>"}))


def test_macro_workbook_with_vba_project() -> None:
    valid = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    failure("macros_not_allowed", data=inject(valid, {"xl/vbaProject.bin": b"\x00" * 10}))


def test_macro_enabled_content_type() -> None:
    types = (
        b'<Types><Override ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/>'
        b"</Types>"
    )
    failure("macros_not_allowed", data=make_zip({"[Content_Types].xml": types}))


def test_too_many_zip_entries() -> None:
    entries = {f"f{i}.txt": b"x" for i in range(spec.MAX_ZIP_ENTRIES + 1)}
    entries["[Content_Types].xml"] = b"<Types/>"
    failure("invalid_file", data=make_zip(entries))


def test_zip_bomb_by_declared_size() -> None:
    size = spec.MAX_UNCOMPRESSED_BYTES + 1
    data = make_zip({"[Content_Types].xml": b"<Types/>", "xl/big.bin": b"\x00" * size})
    assert len(data) < 200_000  # tiny on the wire, huge when unpacked
    failure("invalid_file", data=data)


def test_encrypted_entry() -> None:
    failure("invalid_file", data=make_zip({"[Content_Types].xml": b"<Types/>"}, flag_bits=0x1))


def test_oversized_content_types() -> None:
    failure("invalid_file", data=make_zip({"[Content_Types].xml": b" " * (2 * 1024 * 1024)}))


def test_too_many_sheets() -> None:
    sheets: dict[str, list[list[object]]] = {f"_n{i}": [["x"]] for i in range(spec.MAX_SHEETS + 1)}
    failure("invalid_file", data=xlsx_bytes(sheets))


def test_unreadable_sheet_xml_is_invalid_file() -> None:
    valid = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    failure("invalid_file", data=inject(valid, {"xl/worksheets/sheet1.xml": b"<worksheet><nope"}))


def test_xml_entity_bomb_is_not_expanded() -> None:
    bomb = (
        b'<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa">'
        b'<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>'
        b'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        b"<sheetData><row><c t='inlineStr'><is><t>&b;</t></is></c></row></sheetData></worksheet>"
    )
    valid = xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT]})
    with pytest.raises(ApiError) as err:
        parse_xlsx({}, data=inject(valid, {"xl/worksheets/sheet1.xml": bomb}))
    assert err.value.code in {"invalid_file", "missing_columns"}  # rejected or harmless text


# --- sheets -------------------------------------------------------------------------


def test_unknown_sheet_in_xlsx() -> None:
    failure("unknown_sheet", data=xlsx_bytes({"students": [STUDENTS_HEADER], "Sheet1": [["x"]]}))


def test_duplicate_sheet_is_case_insensitive() -> None:
    sheets: dict[str, list[list[object]]] = {
        "students": [STUDENTS_HEADER, STUDENT],
        "Students ": [STUDENTS_HEADER, STUDENT],
    }
    failure("duplicate_sheet", data=xlsx_bytes(sheets))


@pytest.mark.parametrize("sheet", [None, "", "nope"])
def test_csv_needs_a_known_sheet(sheet: str | None) -> None:
    failure(
        "unknown_sheet",
        data=csv_bytes([["login", "full_name", "group_code"], ["a", "b", "c"]]),
        content_type=CSV_CONTENT_TYPE,
        sheet=sheet,
    )


# --- header -------------------------------------------------------------------------


def test_unknown_columns_are_named() -> None:
    err = failure("unknown_columns", data=xlsx_bytes({"students": [[*STUDENTS_HEADER, "Shoe"]]}))
    assert "shoe" in err.message


def test_missing_required_columns_are_named() -> None:
    err = failure("missing_columns", data=xlsx_bytes({"students": [["login"], ["a"]]}))
    assert "full_name" in err.message
    assert "group_code" in err.message
    assert "login" not in err.message.split(":", 1)[1]


def test_duplicate_header() -> None:
    failure("invalid_file", data=xlsx_bytes({"students": [[*STUDENTS_HEADER, "login"]]}))


def test_empty_header_cell_in_the_middle() -> None:
    failure("invalid_file", data=xlsx_bytes({"students": [["login", None, "full_name"]]}))


def test_header_wider_than_the_limit() -> None:
    wide: list[object] = [f"c{i}" for i in range(spec.MAX_COLUMNS + 1)]
    failure("too_many_columns", data=xlsx_bytes({"students": [wide]}))


def test_blank_header_with_data_below_is_missing_columns() -> None:
    failure("missing_columns", data=xlsx_bytes({"students": [[None], STUDENT]}))


# --- rows ---------------------------------------------------------------------------


def test_row_numbers_count_skipped_empty_rows() -> None:
    sheet: list[list[object]] = [
        STUDENTS_HEADER,
        STUDENT,
        [None, None, None],
        ["", "  ", None],
        ["student.002", "Student Sample Two", "CS-21"],
    ]
    assert [r.number for r in parse_xlsx({"students": sheet}).sheets["students"]] == [2, 5]


def test_csv_row_numbers_count_blank_lines() -> None:
    data = b"login,full_name,group_code\na1,N,G\n\n,,\na2,N,G\n"
    assert [r.number for r in parse_csv(data).sheets["students"]] == [2, 5]


def test_data_beyond_the_header_is_too_many_columns() -> None:
    err = failure(
        "too_many_columns", data=xlsx_bytes({"students": [STUDENTS_HEADER, [*STUDENT, "SECRET"]]})
    )
    assert "SECRET" not in err.message
    failure(
        "too_many_columns",
        data=b"login,full_name,group_code\na1,N,G,extra\n",
        content_type=CSV_CONTENT_TYPE,
        sheet="students",
    )


def test_empty_cells_beyond_the_header_are_fine() -> None:
    data = b"login,full_name,group_code\na1,N,G,,\n"
    assert len(parse_csv(data).sheets["students"]) == 1


def test_too_many_rows() -> None:
    rows: list[list[object]] = [[f"a{i}", "N", "G"] for i in range(6)]
    assert (
        len(parse_xlsx({"students": [STUDENTS_HEADER, *rows[:5]]}, max_rows=5).sheets["students"])
        == 5
    )
    failure("too_many_rows", data=xlsx_bytes({"students": [STUDENTS_HEADER, *rows]}), max_rows=5)


def test_too_many_rows_counts_per_sheet() -> None:
    sheets: dict[str, list[list[object]]] = {
        "students": [STUDENTS_HEADER, STUDENT, STUDENT],
        "faculties": [["code", "name"], ["F", "N"], ["G", "N"]],
    }
    assert parse_xlsx(sheets, max_rows=2).errors == []


def test_endless_empty_rows_are_not_walked() -> None:
    blanks: list[list[object]] = [[None, None, None] for _ in range(300)]
    failure(
        "too_many_rows",
        data=xlsx_bytes({"students": [STUDENTS_HEADER, STUDENT, *blanks]}),
        max_rows=5,
    )
    csv_blanks = b"login,full_name,group_code\n" + b",,\n" * 300
    failure(
        "too_many_rows",
        data=csv_blanks,
        content_type=CSV_CONTENT_TYPE,
        sheet="students",
        max_rows=5,
    )


def test_fully_blank_sheet_counts_as_absent() -> None:
    parsed = parse_xlsx({"faculties": [[None]], "students": [STUDENTS_HEADER, STUDENT]})
    assert list(parsed.sheets) == ["students"]


def test_no_data_rows_is_empty_file() -> None:
    failure(
        "empty_file",
        data=xlsx_bytes({"students": [STUDENTS_HEADER], "faculties": [["code", "name"]]}),
    )
    failure("empty_file", data=xlsx_bytes({"_notes": [["only notes"]]}))
    failure("empty_file", data=b"", content_type=CSV_CONTENT_TYPE, sheet="students")
    failure(
        "empty_file",
        data=b"login,full_name,group_code\n",
        content_type=CSV_CONTENT_TYPE,
        sheet="students",
    )


def test_template_is_valid_but_empty() -> None:
    template = build_template()
    with zipfile.ZipFile(io.BytesIO(template)) as archive:
        assert archive.testzip() is None
    failure("empty_file", data=template)


def test_template_has_every_sheet_and_a_readme() -> None:
    import openpyxl

    workbook = openpyxl.load_workbook(io.BytesIO(build_template()), read_only=True)
    try:
        assert workbook.sheetnames == ["_readme", *(s.name for s in spec.SHEETS)]
        header = [c.value for c in next(workbook["lessons"].iter_rows(max_row=1))]
        assert header == list(spec.SHEETS_BY_NAME["lessons"].column_names)
        text = "\n".join(str(row[0].value) for row in workbook["_readme"].iter_rows())
    finally:
        workbook.close()
    assert "groups: code (required), department_code (required), curator_login (optional)" in text
    assert "safe" in text


# --- cell conversion ----------------------------------------------------------------


def test_cell_values_become_text() -> None:
    header: list[object] = [c.name for c in spec.SHEETS_BY_NAME["lessons"].columns]
    row: list[object] = [
        "T",  # term_code
        "G",  # group_code
        "S",  # subject_code
        "t.one",  # teacher_login
        1,  # weekday: int
        datetime.time(9, 5),  # starts_at
        datetime.time(10, 30),  # ends_at
        "  odd  ",  # week_parity: stripped
        "Lab",  # type: kept as typed, the engine lowercases it
        "Hall",
        102.0,  # room: integral float
    ]
    values = parse_xlsx({"lessons": [header, row]}).sheets["lessons"][0].values
    assert values["weekday"] == "1"
    assert values["starts_at"] == "09:05"
    assert values["ends_at"] == "10:30"
    assert values["week_parity"] == "odd"
    assert values["room"] == "102"


def test_numbers_bools_and_dates() -> None:
    sheet: list[list[object]] = [
        ["code", "name"],
        [3.0, 2.5],
        [True, False],
        [datetime.datetime(2026, 9, 1, 8, 30), datetime.date(2026, 9, 2)],
    ]
    rows = parse_xlsx({"faculties": sheet}).sheets["faculties"]
    assert [r.values for r in rows] == [
        {"code": "3", "name": "2.5"},
        {"code": "true", "name": "false"},
        {
            "code": "2026-09-01T08:30:00",
            "name": "2026-09-02T00:00:00",
        },  # Excel stores dates as datetimes
    ]


# --- formulas and length ------------------------------------------------------------


def test_xlsx_formulas_are_rejected_and_never_evaluated() -> None:
    sheet: list[list[object]] = [
        ["code", "name"],
        ["F1", "=1+1"],
        ['=HYPERLINK("http://example.invalid","x")', "ok"],
        ["F3", " =cmd|' /C calc'!A0"],
    ]
    parsed = parse_xlsx({"faculties": sheet})
    assert [r.values for r in parsed.sheets["faculties"]] == [
        {"code": "F1", "name": ""},
        {"code": "", "name": "ok"},
        {"code": "F3", "name": ""},
    ]
    assert parsed.errors == [
        RowError("faculties", 2, "name", "formula_not_allowed"),
        RowError("faculties", 3, "code", "formula_not_allowed"),
        RowError("faculties", 4, "name", "formula_not_allowed"),
    ]


@pytest.mark.parametrize("cell", ["=cmd|' /C calc'!A0", "+1", "-1", "@x", "\tx", " =1+1", "-"])
def test_csv_formula_prefixes_are_rejected(cell: str) -> None:
    parsed = parse_csv(csv_bytes([["code", "name"], ["F1", cell]]), sheet="faculties")
    assert parsed.sheets["faculties"][0].values == {"code": "F1", "name": ""}
    assert parsed.errors == [RowError("faculties", 2, "name", "formula_not_allowed")]


def test_text_cell_in_xlsx_starting_with_a_prefix_is_rejected_too() -> None:
    # A data_type="s" cell cannot be made with append(); craft the sheet XML instead.
    valid = xlsx_bytes({"faculties": [["code", "name"], ["F1", "x"]]})
    sheet = (
        b'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        b'<row r="1"><c r="A1" t="inlineStr"><is><t>code</t></is></c>'
        b'<c r="B1" t="inlineStr"><is><t>name</t></is></c></row>'
        b'<row r="2"><c r="A2" t="inlineStr"><is><t>F1</t></is></c>'
        b'<c r="B2" t="inlineStr"><is><t>@SUM(1)</t></is></c></row>'
        b"</sheetData></worksheet>"
    )
    parsed = parse_xlsx({}, data=inject(valid, {"xl/worksheets/sheet1.xml": sheet}))
    assert parsed.sheets["faculties"][0].values == {"code": "F1", "name": ""}
    assert parsed.errors == [RowError("faculties", 2, "name", "formula_not_allowed")]


def test_too_long_values_are_blanked_and_reported() -> None:
    long_code = "C" * (spec.SHEETS_BY_NAME["faculties"].columns[0].max_length + 1)
    exact = "N" * spec.SHEETS_BY_NAME["faculties"].columns[1].max_length
    parsed = parse_xlsx({"faculties": [["code", "name"], [long_code, exact]]})
    assert parsed.sheets["faculties"][0].values == {"code": "", "name": exact}
    assert parsed.errors == [RowError("faculties", 2, "code", "too_long")]
