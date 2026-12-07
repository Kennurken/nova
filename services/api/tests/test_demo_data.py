"""The demo university rows (DEMO-B1), checked without a database."""

from collections import Counter, defaultdict
from itertools import combinations

from app.auth.accounts import valid_login
from app.demo import data
from app.demo.seed import parsed_file
from app.structure.imports.spec import SHEETS_BY_NAME


def _overlaps(a: dict[str, str], b: dict[str, str]) -> bool:
    same_time = (
        a["term_code"] == b["term_code"]
        and a["weekday"] == b["weekday"]
        and a["starts_at"] == b["starts_at"]
    )
    parities = {a["week_parity"], b["week_parity"]}
    return same_time and (parities != {"odd", "even"})


def test_sizes_match_the_demo_plan() -> None:
    sheets = data.sheets()
    roles = Counter(row["role"] for row in sheets["staff"])
    assert roles == {"teacher": 14, "curator": 3, "dean_office": 1}
    per_group = Counter(row["group_code"] for row in sheets["students"])
    assert per_group == {group: size for group, (_, size) in data.GROUPS.items()}
    assert len(sheets["students"]) == 200
    assert len({row["full_name"] for row in sheets["students"]}) == 200
    assert [row["code"] for row in sheets["terms"]] == ["2026-spring", "2026-fall"]
    # Per term and course: a lecture per subject for each group of the course, a
    # practice per subject and group, a lab per group for subjects with labs.
    expected = 0
    for courses in data.CURRICULUM.values():
        for course, subjects in courses.items():
            groups = len(data.COURSES[course])
            for code in subjects:
                expected += groups * (2 + data.SUBJECTS[code].has_labs)
    assert len(sheets["lessons"]) == expected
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
    terms = {row["code"] for row in sheets["terms"]}
    groups = {row["code"] for row in sheets["groups"]}
    subjects = {row["code"] for row in sheets["subjects"]}
    for lesson in sheets["lessons"]:
        assert (lesson["building"], lesson["room"]) in rooms
        assert lesson["teacher_login"] in teachers
        assert lesson["group_code"] in groups
        assert lesson["subject_code"] in subjects
        assert lesson["term_code"] in terms


def test_parsed_file_is_stable_and_fills_every_column() -> None:
    first, second = parsed_file(), parsed_file()
    assert first.sha256 == second.sha256
    for name, rows in first.sheets.items():
        columns = set(SHEETS_BY_NAME[name].column_names)
        assert all(set(row.values) == columns for row in rows)
        assert [row.number for row in rows] == list(range(2, len(rows) + 2))


def test_every_group_has_classes_on_most_days() -> None:
    """The greedy timetable spreads a group's week, it does not pile it on Monday."""
    for term, courses in data.CURRICULUM.items():
        for course in courses:
            for group in data.COURSES[course]:
                days = {
                    row["weekday"]
                    for row in data.lessons()
                    if row["term_code"] == term and row["group_code"] == group
                }
                assert len(days) >= 4, (term, group, days)
