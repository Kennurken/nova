"""The demo fixture for the web demo mode (`app/demo/fixture.py`): pure, no database."""

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from app import cli
from app.api.grades import GradeOut
from app.api.structure import GroupOut, LessonOut, SubjectOut
from app.api.students import StudentOut
from app.demo import data, fixture
from app.demo import grades as rules
from app.structure.weeks import education_week


@pytest.fixture(scope="module")
def built() -> dict[str, Any]:
    return fixture.build()


def test_the_export_never_changes(built: dict[str, Any]) -> None:
    dumped = json.dumps(built, ensure_ascii=False, sort_keys=True)
    assert dumped == json.dumps(fixture.build(), ensure_ascii=False, sort_keys=True)


def test_objects_have_the_shape_of_the_api_answers(built: dict[str, Any]) -> None:
    for group in built["groups"]:
        GroupOut.model_validate(group)
    for subject in built["subjects"]:
        SubjectOut.model_validate(subject)
    for lesson in built["lessons"]:
        LessonOut.model_validate(lesson)
    groups = {g["id"]: g["code"] for g in built["groups"]}
    for student in built["students"]:
        StudentOut.model_validate(student | {"group_code": groups[student["group_id"]]})


def test_it_is_the_university_seed_demo_creates(built: dict[str, Any]) -> None:
    students = built["students"]
    assert len(students) == len(data.GROUPS) * data.STUDENTS_PER_GROUP
    assert len(built["lessons"]) == len(data.lessons())
    names = {s["login"]: s["full_name"] for s in students}
    assert names[data.student_login("SE-24-1", 2)] == "Исаева Аружан"  # same as the web roster
    assert {s["login"] for s in built["staff"]} | set(names) | {data.ADMIN_LOGIN} == (data.logins())


def test_nothing_secret_goes_out(built: dict[str, Any]) -> None:
    text = json.dumps(built).lower()
    for word in ("password", "totp", "secret", "recovery"):
        assert word not in text


def test_grades_follow_the_seed_rules(built: dict[str, Any]) -> None:
    students, lessons = built["students"], built["lessons"]
    class_grades = built["class_grades"]
    assert len(class_grades) > 4000
    seen = set()
    for student_i, lesson_i, held_on, points in class_grades:
        student, lesson = students[student_i], lessons[lesson_i]
        day = date.fromisoformat(held_on)
        assert lesson["lesson_type"] in rules.GRADED_TYPES
        assert student["group_id"] == lesson["group"]["id"]
        assert day <= rules.GRADES_UNTIL
        assert day.isoweekday() == lesson["weekday"]
        week = education_week(date(2026, 9, 1), date(2026, 12, 31), day)
        assert week is not None
        assert lesson["week_parity"] in ("all", week.parity)
        assert points == rules.points(
            student["login"], lesson["subject"]["code"], lesson["lesson_type"], day
        )
        seen.add((student_i, lesson_i, held_on))
        # Expanded, a row is a valid GradeOut.
        GradeOut.model_validate(
            {
                "id": "00000000-0000-4000-8000-000000000000",
                "student_id": student["id"],
                "group_id": student["group_id"],
                "term_id": lesson["term"]["id"],
                "subject_id": lesson["subject"]["id"],
                "kind": "class",
                "lesson_id": lesson["id"],
                "held_on": held_on,
                "points": points,
                "updated_at": "2026-11-29T00:00:00Z",
            }
        )
    assert len(seen) == len(class_grades)  # one grade per key
    milestones = built["milestone_grades"]
    assert len(milestones) == len(data.SUBJECTS) * len(students)
    assert {kind for _, _, kind, _ in milestones} == {"midterm1"}


def test_the_cli_prints_utf8_json(capsysbinary: pytest.CaptureFixture[bytes]) -> None:
    cli.main(["export-demo-fixture"])
    out = capsysbinary.readouterr().out
    assert json.loads(out.decode("utf-8")) == json.loads(json.dumps(fixture.build()))
    assert "Демо-университет".encode() in out


def test_every_room_of_the_campus_goes_out(built: dict[str, Any]) -> None:
    assert {(r["building_name"], r["name"]) for r in built["rooms"]} == set(data.ROOMS)
    used = {lesson["room"]["id"] for lesson in built["lessons"] if lesson["room"]}
    assert used <= {r["id"] for r in built["rooms"]}


def test_the_web_demo_ships_the_current_export(built: dict[str, Any]) -> None:
    """`apps/web/src/demo/university.json` is this export; `pnpm demo:fixture` refreshes it."""
    web = Path(__file__).resolve().parents[3] / "apps/web/src/demo/university.json"
    if not web.exists():  # the API image is built without the web app
        pytest.skip("apps/web is not next to this checkout")
    assert json.loads(web.read_text(encoding="utf-8")) == json.loads(json.dumps(built)), (
        "run `pnpm --filter @nova/web demo:fixture` and commit the result"
    )
