"""Builders for import files and a small fictional university used across import tests."""

import csv
import io

from openpyxl import Workbook

from app.structure.imports.spec import SHEETS


def xlsx_bytes(sheets: dict[str, list[list[object]]]) -> bytes:
    """An XLSX with one sheet per key; the first inner list is the header row."""
    workbook = Workbook(write_only=True)
    for title, rows in sheets.items():
        sheet = workbook.create_sheet(title)
        for row in rows:
            sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def csv_bytes(rows: list[list[str]], delimiter: str = ",") -> bytes:
    buffer = io.StringIO(newline="")
    csv.writer(buffer, delimiter=delimiter, lineterminator="\r\n").writerows(rows)
    return buffer.getvalue().encode("utf-8")


def _table(name: str, rows: list[list[str]]) -> list[list[object]]:
    sheet = next(s for s in SHEETS if s.name == name)
    table: list[list[object]] = [list(sheet.column_names)]
    table.extend(list(row) for row in rows)
    return table


# Fictional on purpose: invented names, every reference resolves inside the file.
SAMPLE: dict[str, list[list[object]]] = {
    "terms": _table(
        "terms",
        [
            ["2026-AUT", "Autumn term 2026", "2026-09-01", "2026-12-26"],
            ["2027-SPR", "Spring term 2027", "2027-01-25", "2027-05-29"],
        ],
    ),
    "faculties": _table(
        "faculties",
        [["FIT", "Faculty of Imaginary Technology"], ["FHS", "Faculty of Fictional Studies"]],
    ),
    "departments": _table(
        "departments",
        [
            ["FIT-CS", "Department of Pretend Computing", "FIT"],
            ["FIT-SE", "Department of Make-Believe Engineering", "FIT"],
            ["FHS-LIT", "Department of Invented Literature", "FHS"],
        ],
    ),
    "staff": _table(
        "staff",
        [
            ["dean.north", "Dean Office Sample One", "dean_office", "FIT"],
            ["teacher.one", "Teacher Sample One", "teacher", ""],
            ["teacher.two", "Teacher Sample Two", "teacher", ""],
            ["curator.one", "Curator Sample One", "curator", ""],
        ],
    ),
    "groups": _table(
        "groups",
        # The committed workbook predates `admission_year`: a file without it stays valid.
        [["CS-21", "FIT-CS", "curator.one", ""], ["SE-22", "FIT-SE", "", ""]],
    ),
    "subjects": _table(
        "subjects",
        [
            ["ALG", "Algorithms for Nobody", "FIT-CS"],
            ["DB", "Databases of Nowhere", "FIT-SE"],
            ["LIT-1", "Fictional Literature", "FHS-LIT"],
        ],
    ),
    "students": _table(
        "students",
        [
            ["student.001", "Student Sample One", "CS-21"],
            ["student.002", "Student Sample Two", "CS-21"],
            ["student.003", "Student Sample Three", "CS-21"],
            ["student.004", "Student Sample Four", "SE-22"],
            ["student.005", "Student Sample Five", "SE-22"],
            ["student.006", "Student Sample Six", "SE-22"],
        ],
    ),
    "rooms": _table("rooms", [["Main Hall", "101"], ["Main Hall", "102"]]),
    "lessons": _table(
        "lessons",
        [
            [
                "2026-AUT",
                "CS-21",
                "ALG",
                "teacher.one",
                "1",
                "09:00",
                "10:30",
                "",
                "lecture",
                "Main Hall",
                "101",
            ],
            [
                "2026-AUT",
                "CS-21",
                "DB",
                "teacher.two",
                "2",
                "10:40",
                "12:10",
                "odd",
                "lab",
                "Main Hall",
                "102",
            ],
            [
                "2026-AUT",
                "SE-22",
                "DB",
                "teacher.two",
                "3",
                "09:00",
                "10:30",
                "even",
                "practice",
                "Main Hall",
                "102",
            ],
            ["2027-SPR", "SE-22", "LIT-1", "teacher.one", "4", "13:00", "14:30", "", "", "", ""],
        ],
    ),
}
