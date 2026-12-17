"""The demo university as one JSON document, for the web demo mode (DEMO-U0): no database.

`python -m app.cli export-demo-fixture > demo.json` writes what `seed-demo` would create,
from the same rules (`app/demo/data.py`, `app/demo/grades.py`). The web demo can then
show the same university as the real API.

Ids are UUIDv5 of a natural key, so every export is byte-for-byte the same; they are
not the ids a database run gets (those are random). Objects follow the API answers
(`GroupOut`, `SubjectOut`, `LessonOut`, `MemberOut`, ...).

Format 4 (DF5) adds the filled-in student profiles, as their owners see them.
Format 3 (DF4) adds faculties, departments and the groups' year of admission.

Since format 2 (DEMO-P2) there are no grades in it: they are tens of thousands, too many for
the web bundle. The web demo computes them from the same rules
(`apps/web/src/demo/gradeRules.ts`), and `grades_check` holds, per term, how many class
and milestone grades the rules give up to `grades_until` and the sum of their points,
so a web test catches any drift between the two implementations.

No passwords and no TOTP secrets: the demo mode has its own (`apps/web/src/demo/`).
"""

import uuid
from datetime import date
from typing import Any, Final

from app.demo import data, grades

FORMAT_VERSION: Final = 5  # 5: room capacity and the pair grid (DF2, DF10)
# Fixed namespace: the same natural key always gives the same id.
NAMESPACE: Final = uuid.UUID("6f0c2a1e-5d4b-4c3a-9e8f-7a6b5c4d3e2f")


def _id(kind: str, *key: str) -> str:
    return str(uuid.uuid5(NAMESPACE, "|".join((kind, *key))))


def build() -> dict[str, Any]:
    rows = data.sheets()
    terms: list[dict[str, Any]] = []
    for term in rows["terms"]:
        code = term["code"].upper()  # the import engine stores codes upper-case
        terms.append(
            {
                "id": _id("term", code),
                "code": code,
                "name": term["name"],
                "starts_on": term["starts_on"],
                "ends_on": term["ends_on"],
            }
        )
    term_by_code = {t["code"]: t for t in terms}

    staff: list[dict[str, Any]] = [
        {
            "id": _id("user", s["login"]),
            "login": s["login"],
            "full_name": s["full_name"],
            "role": s["role"],
        }
        for s in rows["staff"]
    ]
    staff.append(
        {
            "id": _id("user", data.ADMIN_LOGIN),
            "login": data.ADMIN_LOGIN,
            "full_name": data.ADMIN_NAME,
            "role": "university_admin",
        }
    )
    staff_by_login = {s["login"]: s for s in staff}
    departments = {d["code"]: _id("department", d["code"]) for d in rows["departments"]}

    groups: list[dict[str, Any]] = []
    for g in rows["groups"]:
        curator = staff_by_login[g["curator_login"]]
        groups.append(
            {
                "id": _id("group", g["code"]),
                "code": g["code"],
                "department_id": departments[g["department_code"]],
                "admission_year": int(g["admission_year"]),
                "curator": {"id": curator["id"], "full_name": curator["full_name"]},
            }
        )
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
            "capacity": data.room_capacity(r["name"]),
        }
        for r in rows["rooms"]
    }

    lessons: list[dict[str, Any]] = []
    for row in rows["lessons"]:
        group, subject = group_by_code[row["group_code"]], subject_by_code[row["subject_code"]]
        teacher = staff_by_login[row["teacher_login"]]
        term = term_by_code[row["term_code"].upper()]
        key = (
            term["code"],
            row["group_code"],
            row["subject_code"],
            row["type"],
            row["weekday"],
            row["starts_at"],
        )
        lessons.append(
            {
                "id": _id("lesson", *key),
                "term": {"id": term["id"], "code": term["code"]},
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

    built = {
        "format": FORMAT_VERSION,
        "university": {"slug": data.SLUG, "name": data.NAME},
        "grades_until": grades.GRADES_UNTIL.isoformat(),
        "grade_rules": {
            "graded_share": grades.GRADED_SHARE,
            "graded_types": sorted(grades.GRADED_TYPES),
            "midterm1_week": grades.MIDTERM1_WEEK,
            "midterm2_week": grades.MIDTERM2_WEEK,
        },
        "terms": terms,
        "staff": staff,
        "rooms": sorted(rooms.values(), key=lambda r: (r["building_name"], r["name"])),
        "pair_slots": [
            {"number": n, "starts_at": start, "ends_at": end}
            for n, (start, end) in enumerate(data.SLOTS, start=1)
        ],
        "faculties": [
            {"id": _id("faculty", f["code"]), "code": f["code"], "name": f["name"]}
            for f in rows["faculties"]
        ],
        "departments": [
            {
                "id": departments[d["code"]],
                "code": d["code"],
                "name": d["name"],
                "faculty_id": _id("faculty", d["faculty_code"]),
            }
            for d in rows["departments"]
        ],
        "groups": groups,
        "subjects": subjects,
        "students": students,
        "lessons": lessons,
        "profiles": [
            {"student_id": _id("user", login), **profile}
            for login, profile in data.PROFILES.items()
        ],
    }
    built["grades_check"] = grades_check(built, grades.GRADES_UNTIL)
    return built


def planned(built: dict[str, Any], until: date) -> list[tuple[str, str, str, str, int]]:
    """Every grade the rules give up to `until`, as
    `(term id, student login, "class" or milestone kind, key, points)`."""
    by_group: dict[str, list[str]] = {}
    for s in built["students"]:
        by_group.setdefault(s["group_id"], []).append(s["login"])
    out: list[tuple[str, str, str, str, int]] = []
    for term in built["terms"]:
        starts_on = date.fromisoformat(term["starts_on"])
        ends_on = date.fromisoformat(term["ends_on"])
        mine = [x for x in built["lessons"] if x["term"]["id"] == term["id"]]
        for lesson in mine:
            days = grades.LessonDays(
                lesson["weekday"], lesson["week_parity"], lesson["lesson_type"]
            )
            for day in grades.class_days(days, starts_on, ends_on, until):
                key = (lesson["subject"]["code"], lesson["lesson_type"], day)
                for login in by_group[lesson["group"]["id"]]:
                    if grades.graded_in_class(login, *key):
                        out.append(
                            (
                                term["id"],
                                login,
                                "class",
                                f"{lesson['id']}|{day}",
                                grades.points(login, *key),
                            )
                        )
        taught = sorted({(x["group"]["id"], x["subject"]["code"]) for x in mine})
        for kind in grades.milestones_due(starts_on, ends_on, until):
            for group_id, code in taught:
                for login in by_group[group_id]:
                    out.append((term["id"], login, kind, code, grades.points(login, code, kind)))
    return out


def grades_check(built: dict[str, Any], until: date) -> dict[str, dict[str, int]]:
    """Per term id: class grades, milestone grades and the sum of all their points."""
    check = {t["id"]: {"class": 0, "milestones": 0, "points": 0} for t in built["terms"]}
    for term_id, _, kind, _, points in planned(built, until):
        check[term_id]["class" if kind == "class" else "milestones"] += 1
        check[term_id]["points"] += points
    return check
