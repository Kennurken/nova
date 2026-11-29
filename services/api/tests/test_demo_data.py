"""The demo university rows (DEMO-B1), checked without a database."""

from collections import Counter, defaultdict
from itertools import combinations

from app.auth.accounts import valid_login
from app.demo import data
from app.demo.seed import parsed_file
from app.structure.imports.spec import SHEETS_BY_NAME


def _overlaps(a: dict[str, str], b: dict[str, str]) -> bool:
    same_time = a["weekday"] == b["weekday"] and a["starts_at"] == b["starts_at"]
    parities = {a["week_parity"], b["week_parity"]}
    return same_time and (parities != {"odd", "even"})


def test_sizes_match_the_demo_plan() -> None:
    sheets = data.sheets()
    roles = Counter(row["role"] for row in sheets["staff"])
    assert roles == {"teacher": 6, "curator": 1}
    per_group = Counter(row["group_code"] for row in sheets["students"])
    assert per_group == {group: 20 for group in data.GROUPS}
    # A lecture per subject and group, a practice per subject and group, labs for three.
    assert len(sheets["lessons"]) == 6 * 3 + 6 * 3 + 3 * 3
    assert {row["type"] for row in sheets["lessons"]} == {"lecture", "practice", "lab"}
    assert {row["week_parity"] for row in sheets["lessons"]} == {"all", "odd", "even"}


def test_logins_are_valid_and_unique() -> None:
    sheets = data.sheets()
    logins = [row["login"] for row in sheets["staff"] + sheets["students"]]
    logins.append(data.ADMIN_LOGIN)
    assert len(logins) == len(set(logins))
    assert all(valid_login(login) for login in logins)
    assert data.logins() == set(logins)


def test_nobody_is_booked_twice() -> None:
    """A group, teacher or room is in one place at a time; only a joint lecture (same
    subject, teacher and hall for several groups) shares a slot."""
    lessons = data.lessons()
    for key in ("group_code", "teacher_login", "room"):
        by_owner: dict[str, list[dict[str, str]]] = defaultdict(list)
        for lesson in lessons:
            by_owner[lesson[key]].append(lesson)
        for owner, booked in by_owner.items():
            for a, b in combinations(booked, 2):
                joint = (
                    a["type"] == b["type"] == "lecture" and a["subject_code"] == b["subject_code"]
                )
                assert joint or not _overlaps(a, b), (key, owner, a, b)


def test_every_reference_resolves_inside_the_file() -> None:
    sheets = data.sheets()
    rooms = {(row["building"], row["name"]) for row in sheets["rooms"]}
    teachers = {row["login"] for row in sheets["staff"] if row["role"] == "teacher"}
    groups = {row["code"] for row in sheets["groups"]}
    subjects = {row["code"] for row in sheets["subjects"]}
    for lesson in sheets["lessons"]:
        assert (lesson["building"], lesson["room"]) in rooms
        assert lesson["teacher_login"] in teachers
        assert lesson["group_code"] in groups
        assert lesson["subject_code"] in subjects


def test_parsed_file_is_stable_and_fills_every_column() -> None:
    first, second = parsed_file(), parsed_file()
    assert first.sha256 == second.sha256
    for name, rows in first.sheets.items():
        columns = set(SHEETS_BY_NAME[name].column_names)
        assert all(set(row.values) == columns for row in rows)
        assert [row.number for row in rows] == list(range(2, len(rows) + 2))
