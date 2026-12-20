"""The demo fixture for the web demo mode (`app/demo/fixture.py`): pure, no database."""

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from app import cli
from app.api.grades import GradeOut
from app.api.profiles import ContactsOut, ProfileIn
from app.api.structure import GroupOut, LessonOut, SubjectOut
from app.api.students import StudentOut
from app.demo import data, fixture
from app.demo import grades as rules


@pytest.fixture(scope="module")
def built() -> dict[str, Any]:
    return fixture.build()


def test_the_export_never_changes(built: dict[str, Any]) -> None:
    dumped = json.dumps(built, ensure_ascii=False, sort_keys=True)
    assert dumped == json.dumps(fixture.build(), ensure_ascii=False, sort_keys=True)


def test_objects_have_the_shape_of_the_api_answers(built: dict[str, Any]) -> None:
    for group in built["groups"]:
        # The course depends on the day: the export keeps only the year of admission.
        GroupOut.model_validate(group | {"course": None})
    for subject in built["subjects"]:
        SubjectOut.model_validate(subject)
    for lesson in built["lessons"]:
        LessonOut.model_validate(lesson)
    groups = {g["id"]: g["code"] for g in built["groups"]}
    for student in built["students"]:
        StudentOut.model_validate(student | {"group_code": groups[student["group_id"]]})


def test_profiles_are_what_the_api_would_store(built: dict[str, Any]) -> None:
    students = {s["id"] for s in built["students"]}
    assert len(built["profiles"]) == len(data.PROFILES)
    for profile in built["profiles"]:
        assert profile["student_id"] in students
        body = {key: value for key, value in profile.items() if key != "student_id"}
        # Already in the stored form: validation changes nothing.
        stored = ProfileIn.model_validate(body).model_dump(exclude_none=False)
        assert stored["about"] == profile["about"]
        assert stored["projects"] == profile["projects"]
        assert {k: v for k, v in stored["contacts"].items() if v} == profile["contacts"]
        ContactsOut.model_validate(profile["contacts"])


def test_it_is_the_university_seed_demo_creates(built: dict[str, Any]) -> None:
    students = built["students"]
    assert len(students) == sum(size for _, size in data.GROUPS.values())
    assert len(built["lessons"]) == len(data.lessons())
    assert len({x["id"] for x in built["lessons"]}) == len(built["lessons"])
    assert [t["code"] for t in built["terms"]] == ["2026-SPRING", "2026-FALL"]
    names = {s["login"]: s["full_name"] for s in students}
    staff = {s["login"] for s in built["staff"]}
    assert staff | set(names) == data.logins()


def test_nothing_secret_goes_out(built: dict[str, Any]) -> None:
    text = json.dumps(built).lower()
    for word in ("password", "totp", "secret", "recovery"):
        assert word not in text


def test_grades_check_follows_the_seed_rules(built: dict[str, Any]) -> None:
    check = built["grades_check"]
    assert check == fixture.grades_check(built, rules.GRADES_UNTIL)
    spring, fall = (check[t["id"]] for t in built["terms"])
    assert spring["class"] > 8000
    assert fall["class"] > 10000
    planned = fixture.planned(built, rules.GRADES_UNTIL)
    kinds = {(term, kind) for term, _, kind, _, _ in planned}
    spring_id, fall_id = (t["id"] for t in built["terms"])
    # Spring is closed: both midterms and the exam. Fall has both midterms so far.
    assert {k for t, k in kinds if t == spring_id} == {"class", "midterm1", "midterm2", "exam"}
    assert {k for t, k in kinds if t == fall_id} == {"class", "midterm1", "midterm2"}
    keys = [(term, login, kind, key) for term, login, kind, key, _ in planned]
    assert len(keys) == len(set(keys))  # one grade per key
    by_login = {s["login"]: s for s in built["students"]}
    lessons = {x["id"]: x for x in built["lessons"]}
    for _, login, kind, key, points in planned[:2000]:
        assert 0 <= points <= 100
        if kind != "class":
            continue
        lesson_id, held_on = key.split("|")
        lesson, day = lessons[lesson_id], date.fromisoformat(held_on)
        assert lesson["lesson_type"] in rules.GRADED_TYPES
        assert by_login[login]["group_id"] == lesson["group"]["id"]
        assert day.isoweekday() == lesson["weekday"]
        GradeOut.model_validate(
            {
                "id": "00000000-0000-4000-8000-000000000000",
                "student_id": by_login[login]["id"],
                "group_id": lesson["group"]["id"],
                "term_id": lesson["term"]["id"],
                "subject_id": lesson["subject"]["id"],
                "kind": "class",
                "lesson_id": lesson_id,
                "held_on": held_on,
                "points": points,
                "updated_at": "2026-11-29T00:00:00Z",
            }
        )


def test_the_cli_prints_utf8_json(capsysbinary: pytest.CaptureFixture[bytes]) -> None:
    cli.main(["export-demo-fixture"])
    out = capsysbinary.readouterr().out
    assert json.loads(out.decode("utf-8")) == json.loads(json.dumps(fixture.build()))
    assert "Казахский язык".encode() in out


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
