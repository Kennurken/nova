"""The fictional demo university as rows of the structure import template.

Pure data, no database: the same function always returns the same rows, so seeding is
idempotent through the import engine's natural keys. Every name here is made up by
combining common Kazakh and Russian first names and surnames; none belongs to a real
student or teacher.

Timetable layout (no group, teacher or room is ever booked twice in one slot):
- slot 0 or 1: one joint lecture per subject for all three groups, in the big hall;
- slots 2 and 3: one practice per group and subject, each group in its own room;
- slot 4: labs of the three programming subjects, every other week (odd or even).
"""

from typing import Final

SLUG: Final = "demo"
NAME: Final = "Демо-университет Zofu"
ADMIN_LOGIN: Final = "demo.admin"

TERM: Final = {
    "code": "2026-fall",
    "name": "Осенний семестр 2026",
    "starts_on": "2026-09-01",
    "ends_on": "2026-12-31",
}
FACULTY: Final = {"code": "IT", "name": "Факультет информационных технологий"}
DEPARTMENTS: Final = (
    {"code": "SE", "name": "Кафедра программной инженерии", "faculty_code": "IT"},
    {"code": "MATH", "name": "Кафедра математики", "faculty_code": "IT"},
    {"code": "LANG", "name": "Кафедра языков", "faculty_code": "IT"},
)
# (code, name, department, teacher login, teacher full name, has labs)
SUBJECTS: Final = (
    ("ALG", "Алгоритмы и структуры данных", "SE", "t.abenov", "Абенов Ерлан Маратович", True),
    ("DB", "Базы данных", "SE", "t.sokolova", "Соколова Ирина Викторовна", True),
    ("WEB", "Разработка веб-приложений", "SE", "t.nurlanova", "Нурланова Айгерим Болатовна", True),
    ("CALC", "Математический анализ", "MATH", "t.petrov", "Петров Андрей Сергеевич", False),
    ("DM", "Дискретная математика", "MATH", "t.zhaksybek", "Жаксыбек Нурлан Асетович", False),
    ("KAZ", "Казахский язык", "LANG", "t.omarova", "Омарова Динара Ержановна", False),
)
CURATOR: Final = ("c.kassymova", "Касымова Сауле Нурлановна")
GROUPS: Final = ("SE-24-1", "SE-24-2", "SE-24-3")
STUDENTS_PER_GROUP: Final = 20

MAIN: Final = "Главный корпус"
LABS: Final = "Лабораторный корпус"
ROOMS: Final = (
    (MAIN, "101"),
    (MAIN, "102"),
    (MAIN, "103"),
    (MAIN, "104"),
    (MAIN, "201"),
    (MAIN, "202"),
    (MAIN, "203"),
    (MAIN, "204"),
    (MAIN, "301"),
    (MAIN, "302"),
    (LABS, "L1"),
    (LABS, "L2"),
    (LABS, "L3"),
)
SLOTS: Final = (
    ("08:30", "09:50"),
    ("10:00", "11:20"),
    ("11:40", "13:00"),
    ("14:00", "15:20"),
    ("15:30", "16:50"),
)
LECTURE_HALLS: Final = ("101", "102")  # slot 0, slot 1
PRACTICE_ROOMS: Final = ("201", "202", "203")  # one per group
LAB_ROOMS: Final = ("L1", "L2", "L3")  # one per group

_FIRST_NAMES: Final = (
    ("Алихан", "м"),
    ("Аружан", "ж"),
    ("Даниял", "м"),
    ("Дана", "ж"),
    ("Ерасыл", "м"),
    ("Жансая", "ж"),
    ("Иван", "м"),
    ("Камила", "ж"),
    ("Мирас", "м"),
    ("Мадина", "ж"),
    ("Нурсултан", "м"),
    ("Сабина", "ж"),
    ("Тимур", "м"),
    ("Томирис", "ж"),
    ("Арсений", "м"),
    ("Алина", "ж"),
    ("Санжар", "м"),
    ("Асель", "ж"),
    ("Максим", "м"),
    ("Айша", "ж"),
)
# (male form, female form)
_SURNAMES: Final = (
    ("Ахметов", "Ахметова"),
    ("Беков", "Бекова"),
    ("Волков", "Волкова"),
    ("Габдуллин", "Габдуллина"),
    ("Досмагамбетов", "Досмагамбетова"),
    ("Ермеков", "Ермекова"),
    ("Жумабаев", "Жумабаева"),
    ("Исаев", "Исаева"),
    ("Кенжебаев", "Кенжебаева"),
    ("Лебедев", "Лебедева"),
    ("Мухамеджанов", "Мухамеджанова"),
    ("Новиков", "Новикова"),
    ("Оспанов", "Оспанова"),
    ("Сериков", "Серикова"),
    ("Тулегенов", "Тулегенова"),
    ("Уалиев", "Уалиева"),
    ("Федоров", "Федорова"),
    ("Шарипов", "Шарипова"),
    ("Ыбыраев", "Ыбыраева"),
    ("Ким", "Ким"),
)

Sheets = dict[str, list[dict[str, str]]]


def student_login(group: str, number: int) -> str:
    """`SE-24-1`, 7 -> `st.se241.07`."""
    return f"st.{group.lower().replace('-', '')}.{number:02d}"


def logins() -> set[str]:
    """Every account the demo defines, the admin included."""
    rows = sheets()
    return {row["login"] for row in rows["staff"] + rows["students"]} | {ADMIN_LOGIN}


def _student_name(index: int) -> str:
    first, gender = _FIRST_NAMES[index % len(_FIRST_NAMES)]
    # A step coprime with 20 spreads surnames so neighbours in a list differ.
    male, female = _SURNAMES[(index * 7 + index // len(_SURNAMES)) % len(_SURNAMES)]
    return f"{male if gender == 'м' else female} {first}"


def _lesson(
    group: str,
    subject: str,
    teacher: str,
    weekday: int,
    slot: int,
    lesson_type: str,
    building: str,
    room: str,
    week_parity: str = "all",
) -> dict[str, str]:
    starts_at, ends_at = SLOTS[slot]
    return {
        "term_code": TERM["code"],
        "group_code": group,
        "subject_code": subject,
        "teacher_login": teacher,
        "weekday": str(weekday),
        "starts_at": starts_at,
        "ends_at": ends_at,
        "week_parity": week_parity,
        "type": lesson_type,
        "building": building,
        "room": room,
    }


def lessons() -> list[dict[str, str]]:
    rows = []
    for i, (code, _, _, teacher, _, has_labs) in enumerate(SUBJECTS):
        weekday, slot = i % 5 + 1, i // 5  # six lectures over five days
        for group in GROUPS:
            rows.append(
                _lesson(group, code, teacher, weekday, slot, "lecture", MAIN, LECTURE_HALLS[slot])
            )
        for g, group in enumerate(GROUPS):
            practice = (i + 2 * g) % 10  # ten practice slots a week, six used per group
            rows.append(
                _lesson(
                    group,
                    code,
                    teacher,
                    practice // 2 + 1,
                    2 + practice % 2,
                    "practice",
                    MAIN,
                    PRACTICE_ROOMS[g],
                )
            )
            if has_labs:
                rows.append(
                    _lesson(
                        group,
                        code,
                        teacher,
                        (i + g) % 5 + 1,
                        4,
                        "lab",
                        LABS,
                        LAB_ROOMS[g],
                        "odd" if g % 2 == 0 else "even",
                    )
                )
    return rows


def sheets() -> Sheets:
    """All rows of the demo university, keyed by import sheet name."""
    staff = [
        {"login": teacher, "full_name": full_name, "role": "teacher", "faculty_code": ""}
        for _, _, _, teacher, full_name, _ in SUBJECTS
    ]
    staff.append(
        {"login": CURATOR[0], "full_name": CURATOR[1], "role": "curator", "faculty_code": ""}
    )
    students = [
        {
            "login": student_login(group, n + 1),
            "full_name": _student_name(g * STUDENTS_PER_GROUP + n),
            "group_code": group,
        }
        for g, group in enumerate(GROUPS)
        for n in range(STUDENTS_PER_GROUP)
    ]
    return {
        "terms": [dict(TERM)],
        "faculties": [dict(FACULTY)],
        "departments": [dict(d) for d in DEPARTMENTS],
        "staff": staff,
        "groups": [
            {"code": group, "department_code": "SE", "curator_login": CURATOR[0]}
            for group in GROUPS
        ],
        "subjects": [
            {"code": code, "name": name, "department_code": department}
            for code, name, department, _, _, _ in SUBJECTS
        ],
        "students": students,
        "rooms": [{"building": building, "name": name} for building, name in ROOMS],
        "lessons": lessons(),
    }
