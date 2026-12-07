"""The demo university as one JSON document, for the web demo mode (DEMO-U0): no database.

`python -m app.cli export-demo-fixture > demo.json` writes what `seed-demo` would create,
from the same rules (`app/demo/data.py`, `app/demo/grades.py`), with the grades up to
`GRADES_UNTIL`. The web demo can then show the same university as the real API.

Ids are UUIDv5 of a natural key, so every export is byte-for-byte the same; they are
not the ids a database run gets (those are random). Objects follow the API answers
(`GroupOut`, `SubjectOut`, `LessonOut`, `MemberOut`, ...). Grades are compact, because
there are thousands of them:

    "class_grades": [[student, lesson, "2026-09-08", 78], ...]   # indexes into
    "milestone_grades": [[student, subject, "midterm1", 81], ...] # students / lessons / subjects

No passwords and no TOTP secrets: the demo mode has its own (`apps/web/src/demo/`).
"""

import uuid
from datetime import date
from typing import Any, Final

from app.demo import data, grades

FORMAT_VERSION: Final = 1
# Fixed namespace: the same natural key always gives the same id.
NAMESPACE: Final = uuid.UUID("6f0c2a1e-5d4b-4c3a-9e8f-7a6b5c4d3e2f")


def _id(kind: str, *key: str) -> str:
    return str(uuid.uuid5(NAMESPACE, "|".join((kind, *key))))


def build() -> dict[str, Any]:
    rows = data.sheets()
    term = data.TERM
    starts_on, ends_on = date.fromisoformat(term["starts_on"]), date.fromisoformat(term["ends_on"])
    code = term["code"].upper()  # the import engine stores codes upper-case
    term_id = _id("term", code)

    staff: list[dict[str, Any]] = [
        {
            "id": _id("user", s["login"]),
            "login": s["login"],
            "full_name": s["full_name"],
            "role": s["role"],
        }
        for s in rows["staff"]
    ]
    staff_by_login = {s["login"]: s for s in staff}
    curator = staff_by_login[data.CURATOR[0]]
    departments = {d["code"]: _id("department", d["code"]) for d in rows["departments"]}

    groups: list[dict[str, Any]] = [
        {
            "id": _id("group", g["code"]),
            "code": g["code"],
            "department_id": departments[g["department_code"]],
            "curator": {"id": curator["id"], "full_name": curator["full_name"]},
        }
        for g in rows["groups"]
    ]
    group_by_code = {g["code"]: g for g in groups}
    subjects: list[dict[str, Any]] = [
        {
            "id": _id("subject", s["code"]),
            "code": s["code"],
            "name": s["name"],
            "department_id": departments[s["department_code"]],
        }
        for s in rows["subjects"]
    ]
    subject_by_code = {s["code"]: s for s in subjects}
    students: list[dict[str, Any]] = [
        {
            "id": _id("user", s["login"]),
            "login": s["login"],
            "full_name": s["full_name"],
            "group_id": group_by_code[s["group_code"]]["id"],
        }
        for s in rows["students"]
    ]
    rooms = {
        (r["building"], r["name"]): {
            "id": _id("room", r["building"], r["name"]),
            "name": r["name"],
            "building_id": _id("building", r["building"]),
            "building_name": r["building"],
        }
        for r in rows["rooms"]
    }

    lessons: list[dict[str, Any]] = []
    for row in rows["lessons"]:
        group, subject = group_by_code[row["group_code"]], subject_by_code[row["subject_code"]]
        teacher = staff_by_login[row["teacher_login"]]
        key = (
            row["group_code"],
            row["subject_code"],
            row["type"],
            row["weekday"],
            row["starts_at"],
        )
        lessons.append(
            {
                "id": _id("lesson", *key),
                "term": {"id": term_id, "code": code},
                "lesson_type": row["type"],
                "group": {"id": group["id"], "code": group["code"]},
                "subject": {"id": subject["id"], "code": subject["code"], "name": subject["name"]},
                "teacher": {"id": teacher["id"], "full_name": teacher["full_name"]},
                "room": rooms.get((row["building"], row["room"])),
                "weekday": int(row["weekday"]),
                "starts_at": row["starts_at"],
                "ends_at": row["ends_at"],
                "week_parity": row["week_parity"],
            }
        )

    student_index = {s["id"]: i for i, s in enumerate(students)}
    by_group: dict[str, list[dict[str, Any]]] = {}
    for s in students:
        by_group.setdefault(s["group_id"], []).append(s)
    for members in by_group.values():
        members.sort(key=lambda s: s["login"])

    class_grades: list[list[Any]] = []
    for index, lesson in enumerate(lessons):
        days = grades.LessonDays(lesson["weekday"], lesson["week_parity"], lesson["lesson_type"])
        for day in grades.class_days(days, starts_on, ends_on, grades.GRADES_UNTIL):
            grade_key = (lesson["subject"]["code"], lesson["lesson_type"], day)
            for s in by_group[lesson["group"]["id"]]:
                if grades.graded_in_class(s["login"], *grade_key):
                    class_grades.append(
                        [
                            student_index[s["id"]],
                            index,
                            day.isoformat(),
                            grades.points(s["login"], *grade_key),
                        ]
                    )
    milestone_grades: list[list[Any]] = []
    if grades.midterm1_due(starts_on, grades.GRADES_UNTIL):
        taught = sorted({(x["group"]["id"], x["subject"]["code"]) for x in lessons})
        subject_index = {s["code"]: i for i, s in enumerate(subjects)}
        for group_id, subject_code in taught:
            for s in by_group[group_id]:
                points = grades.points(s["login"], subject_code, "midterm1")
                milestone_grades.append(
                    [student_index[s["id"]], subject_index[subject_code], "midterm1", points]
                )
    class_grades.sort(key=lambda g: (g[2], g[1], g[0]))

    return {
        "format": FORMAT_VERSION,
        "university": {"slug": data.SLUG, "name": data.NAME},
        "grades_until": grades.GRADES_UNTIL.isoformat(),
        "terms": [
            {
                "id": term_id,
                "code": code,
                "name": term["name"],
                "starts_on": term["starts_on"],
                "ends_on": term["ends_on"],
            }
        ],
        "staff": staff,
        "rooms": sorted(rooms.values(), key=lambda r: (r["building_name"], r["name"])),
        "groups": groups,
        "subjects": subjects,
        "students": students,
        "lessons": lessons,
        "class_grades": class_grades,
        "milestone_grades": milestone_grades,
    }
