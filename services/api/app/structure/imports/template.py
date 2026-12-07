"""The downloadable import template: an XLSX workbook generated from `SHEETS`.

Built from the spec rather than stored as a file, so the template cannot drift from
what the parser accepts.
"""

import io

from openpyxl import Workbook

from app.structure.imports.spec import SHEETS

_INTRO = (
    "Nova structure import template.",
    "Fill only the sheets you need: sheets and columns are matched by their names.",
    "One row is one object (a faculty, a student, a lesson...). Empty rows are ignored.",
    "Rows refer to each other by code or login, never by id. A reference must exist in the"
    " file or already in the system.",
    "Importing the same file again is safe: nothing is duplicated, unchanged rows change nothing.",
    "Cells starting with = + - @ are rejected: type plain text only.",
    "Sheets whose name starts with an underscore (like this one) are ignored.",
)


def _readme_lines() -> list[str]:
    lines = list(_INTRO)
    lines.append("")
    for sheet in SHEETS:
        parts = [f"{c.name} ({'required' if c.required else 'optional'})" for c in sheet.columns]
        lines.append(f"{sheet.name}: {', '.join(parts)}")
    return lines


def build_template() -> bytes:
    """An XLSX with a `_readme` sheet and one header-only sheet per template sheet."""
    workbook = Workbook(write_only=True)
    readme = workbook.create_sheet("_readme")
    readme.column_dimensions["A"].width = 110
    for line in _readme_lines():
        readme.append([line])
    for sheet in SHEETS:
        workbook.create_sheet(sheet.name).append(list(sheet.column_names))
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()
