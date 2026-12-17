"""The fictional demo university as rows of the structure import template.

Pure data, no database: the same function always returns the same rows, so seeding is
idempotent through the import engine's natural keys. Every name here is made up by
combining common Kazakh and Russian first names and surnames; none belongs to a real
student or teacher.

Scale (DEMO-P2, Ken's ruling 2026-12-07): one faculty, five departments, eight groups
on three courses, 200 students, 13 teachers, three curators, a dean's office, two
buildings, two terms (spring 2026 closed, fall 2026 running).

Timetable: `lessons()` places every class with a greedy, deterministic search over five
days and five slots, so no group, teacher or room is ever booked twice in one slot and
week parity. Each course hears one lecture per subject together, in a lecture hall;
each group has one practice per subject in a classroom and, for subjects with labs, a
lab every other week (odd or even by group) in the lab building.
"""

from dataclasses import dataclass
from typing import Any, Final

SLUG: Final = "demo"
NAME: Final = "Nova University"
ADMIN_LOGIN: Final = "demo.admin"
ADMIN_NAME: Final = "Серикбаева Гульнар Амантаевна"

SPRING: Final = {
    "code": "2026-spring",
    "name": "Весенний семестр 2026",
    "starts_on": "2026-01-12",
    "ends_on": "2026-05-24",
}
FALL: Final = {
    "code": "2026-fall",
    "name": "Осенний семестр 2026",
    "starts_on": "2026-09-01",
    "ends_on": "2026-12-31",
}
TERMS: Final = (SPRING, FALL)
# The running term: the one the demo takes place in.
TERM: Final = FALL

FACULTY: Final = {"code": "IT", "name": "Факультет информационных технологий"}
DEPARTMENTS: Final = (
    {"code": "SE", "name": "Кафедра программной инженерии", "faculty_code": "IT"},
    {"code": "CS", "name": "Кафедра компьютерных наук", "faculty_code": "IT"},
    {"code": "MATH", "name": "Кафедра математики", "faculty_code": "IT"},
    {"code": "LANG", "name": "Кафедра языков", "faculty_code": "IT"},
    {"code": "HUM", "name": "Кафедра социально-гуманитарных дисциплин", "faculty_code": "IT"},
)

# login -> full name
TEACHERS: Final = {
    "t.abenov": "Абенов Ерлан Маратович",
    "t.sokolova": "Соколова Ирина Викторовна",
    "t.nurlanova": "Нурланова Айгерим Болатовна",
    "t.morozov": "Морозов Дмитрий Игоревич",
    "t.kim": "Ким Виктор Сергеевич",
    "t.ermekov": "Ермеков Асхат Бауржанович",
    "t.lebedeva": "Лебедева Ольга Николаевна",
    "t.sarsenbayeva": "Сарсенбаева Мадина Ериковна",
    "t.petrov": "Петров Андрей Сергеевич",
    "t.zhaksybek": "Жаксыбек Нурлан Асетович",
    "t.bekova": "Бекова Алия Нуржановна",
    "t.omarova": "Омарова Динара Ержановна",
    "t.smagulova": "Смагулова Жанна Аскаровна",
    "t.tulegenov": "Тулегенов Арман Серикович",
}
CURATORS: Final = {
    "c.volkov": "Волков Сергей Павлович",
    "c.kassymova": "Касымова Сауле Нурлановна",
    "c.dzhaksylykova": "Джаксылыкова Айнур Маратовна",
}
DEAN_OFFICE: Final = ("d.alimova", "Алимова Жанар Кайратовна")


@dataclass(frozen=True)
class SubjectInfo:
    name: str
    department: str
    teacher: str
    has_labs: bool


SUBJECTS: Final = {
    "ALG": SubjectInfo("Алгоритмы и структуры данных", "SE", "t.abenov", True),
    "DB": SubjectInfo("Базы данных", "SE", "t.sokolova", True),
    "WEB": SubjectInfo("Разработка веб-приложений", "SE", "t.nurlanova", True),
    "SWE": SubjectInfo("Проектирование программного обеспечения", "SE", "t.morozov", False),
    "PROG": SubjectInfo("Основы программирования", "CS", "t.kim", True),
    "OOP": SubjectInfo("Объектно-ориентированное программирование", "CS", "t.kim", True),
    "OS": SubjectInfo("Операционные системы", "CS", "t.ermekov", True),
    "NET": SubjectInfo("Компьютерные сети", "CS", "t.lebedeva", True),
    "ML": SubjectInfo("Машинное обучение", "CS", "t.sarsenbayeva", True),
    "CALC": SubjectInfo("Математический анализ", "MATH", "t.petrov", False),
    "CALC1": SubjectInfo("Математический анализ I", "MATH", "t.bekova", False),
    "LINALG": SubjectInfo("Линейная алгебра", "MATH", "t.bekova", False),
    "DM": SubjectInfo("Дискретная математика", "MATH", "t.zhaksybek", False),
    "PROB": SubjectInfo("Теория вероятностей и статистика", "MATH", "t.petrov", False),
    "KAZ": SubjectInfo("Казахский язык", "LANG", "t.omarova", False),
    "ENG": SubjectInfo("Английский язык", "LANG", "t.smagulova", False),
    "HIST": SubjectInfo("Современная история Казахстана", "HUM", "t.tulegenov", False),
    "PHIL": SubjectInfo("Философия", "HUM", "t.tulegenov", False),
}

# group code -> (curator login, number of students)
GROUPS: Final = {
    "SE-23-1": ("c.volkov", 23),
    "SE-23-2": ("c.volkov", 24),
    "SE-24-1": ("c.kassymova", 25),
    "SE-24-2": ("c.kassymova", 26),
    "SE-24-3": ("c.kassymova", 24),
    "SE-25-1": ("c.dzhaksylykova", 27),
    "SE-25-2": ("c.dzhaksylykova", 26),
    "SE-25-3": ("c.dzhaksylykova", 25),
}
# course -> the September it was admitted in
ADMISSION_YEARS: Final = {"SE-23": 2024, "SE-24": 2025, "SE-25": 2026}
COURSES: Final = {
    "SE-23": ("SE-23-1", "SE-23-2"),
    "SE-24": ("SE-24-1", "SE-24-2", "SE-24-3"),
    "SE-25": ("SE-25-1", "SE-25-2", "SE-25-3"),
}
# term code -> course -> subjects. SE-25 enrolled in September 2026.
CURRICULUM: Final[dict[str, dict[str, tuple[str, ...]]]] = {
    SPRING["code"]: {
        "SE-23": ("ALG", "DB", "WEB", "CALC", "DM"),
        "SE-24": ("OOP", "LINALG", "ENG", "HIST", "KAZ"),
    },
    FALL["code"]: {
        "SE-23": ("OS", "NET", "ML", "SWE", "PROB", "PHIL"),
        "SE-24": ("ALG", "DB", "WEB", "CALC", "DM", "KAZ"),
        "SE-25": ("PROG", "CALC1", "LINALG", "ENG", "HIST", "KAZ"),
    },
}

MAIN: Final = "Главный корпус"
LABS: Final = "Лабораторный корпус"
LECTURE_HALLS: Final = ("101", "102", "103")
CLASSROOMS: Final = tuple(f"{floor}0{n}" for floor in (1, 2, 3) for n in (1, 2, 3, 4, 5, 6))[3:]
LAB_ROOMS: Final = ("L1", "L2", "L3", "L4", "L5", "L6")
ROOMS: Final = (
    *((MAIN, r) for r in (*LECTURE_HALLS, *CLASSROOMS)),
    *((LABS, r) for r in LAB_ROOMS),
)
# Seats per room (DF10): lecture halls hold a stream, classrooms a group, labs half of one.


def room_capacity(name: str) -> int:
    if name in LECTURE_HALLS:
        return 120
    return 20 if name in LAB_ROOMS else 30


SLOTS: Final = (
    ("08:30", "09:50"),
    ("10:00", "11:20"),
    ("11:40", "13:00"),
    ("14:00", "15:20"),
    ("15:30", "16:50"),
)
WEEKDAYS: Final = (1, 2, 3, 4, 5)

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
    ("Бекзат", "м"),
    ("Дильназ", "ж"),
    ("Ержан", "м"),
    ("Карина", "ж"),
    ("Нурали", "м"),
    ("Злата", "ж"),
    ("Адиль", "м"),
    ("Инкар", "ж"),
    ("Артём", "м"),
    ("Балауса", "ж"),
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
    ("Абдрахманов", "Абдрахманова"),
    ("Байжанов", "Байжанова"),
    ("Григорьев", "Григорьева"),
    ("Есенов", "Есенова"),
    ("Кайратов", "Кайратова"),
    ("Мамыров", "Мамырова"),
    ("Нургалиев", "Нургалиева"),
    ("Павлов", "Павлова"),
    ("Рахимов", "Рахимова"),
    ("Сатпаев", "Сатпаева"),
)

Sheets = dict[str, list[dict[str, str]]]


def student_login(group: str, number: int) -> str:
    """`SE-24-1`, 7 -> `st.se241.07`."""
    return f"st.{group.lower().replace('-', '')}.{number:02d}"


def students() -> list[tuple[str, str, str]]:
    """`(login, full name, group)` of every student, group by group."""
    rows = []
    index = 0
    for group, (_, size) in GROUPS.items():
        for number in range(1, size + 1):
            rows.append((student_login(group, number), _student_name(index), group))
            index += 1
    return rows


# Filled-in profiles (DF5) of a few students of SE-24-1, as `PUT /students/me/profile` takes
# them. The rest are empty, like in any real group. `octocat` is GitHub's own sample account;
# no handle here may belong to a real person.
PROFILES: Final[dict[str, dict[str, Any]]] = {
    "st.se241.01": {
        "about": "Делаю веб-приложения и люблю порядок в базах данных. Ищу команду на хакатон.",
        "contacts": {
            "github": {"value": "octocat", "public": True},
            "telegram": {"value": "nova_demo_student", "public": False},
        },
        "projects": [
            {
                "title": "Где автобус",
                "about": "Карта автобусов города: показывает, когда придёт следующий.",
                "url": None,
            },
            {
                "title": "Конспекты группы",
                "about": "Общий поиск по конспектам. Делали втроём за один семестр.",
                "url": None,
            },
        ],
    },
    "st.se241.02": {
        "about": "Пишу на Python и объясняю алгоритмы одногруппникам перед рубежным контролем.",
        "contacts": {},
        "projects": [
            {
                "title": "Бот-напоминалка",
                "about": "Пишет про дедлайны за день до сдачи.",
                "url": None,
            }
        ],
    },
    "st.se241.04": {
        "about": "Компьютерные сети и железо. Собрал дома сервер из старого ноутбука.",
        "contacts": {},
        "projects": [],
    },
    "st.se241.07": {
        "about": "Рисую интерфейсы и проверяю их на живых людях.",
        "contacts": {},
        "projects": [
            {
                "title": "Меню столовой",
                "about": "Прототип: что сегодня на обед и большая ли очередь.",
                "url": None,
            }
        ],
    },
}


def logins() -> set[str]:
    """Every account the demo defines, the admin included."""
    rows = sheets()
    return {row["login"] for row in rows["staff"] + rows["students"]} | {ADMIN_LOGIN}


def _student_name(index: int) -> str:
    # For a fixed first name the surname steps by one (7 * len + 1 is 1 modulo len), so
    # the first len(_FIRST_NAMES) * len(_SURNAMES) students all have different names.
    first, gender = _FIRST_NAMES[index % len(_FIRST_NAMES)]
    male, female = _SURNAMES[(index * 7 + index // len(_FIRST_NAMES)) % len(_SURNAMES)]
    return f"{male if gender == 'м' else female} {first}"


@dataclass(frozen=True)
class _Class:
    """One weekly class to place: who sits in it, who teaches, which kind of room."""

    term: str
    groups: tuple[str, ...]
    subject: str
    lesson_type: str
    parity: str  # all, odd, even
    rooms: tuple[str, ...]


def _overlaps(a: str, b: str) -> bool:
    return a == "all" or b == "all" or a == b


class _Grid:
    """Who and what is busy in each (weekday, slot) of one term, with week parity."""

    def __init__(self) -> None:
        self.busy: dict[tuple[int, int, str], list[str]] = {}

    def free(self, day: int, slot: int, key: str, parity: str) -> bool:
        return not any(_overlaps(parity, p) for p in self.busy.get((day, slot, key), []))

    def take(self, day: int, slot: int, key: str, parity: str) -> None:
        self.busy.setdefault((day, slot, key), []).append(parity)


def _classes(term: str) -> list[_Class]:
    classes: list[_Class] = []
    courses = CURRICULUM[term]
    for course, subjects in courses.items():
        for subject in subjects:
            classes.append(_Class(term, COURSES[course], subject, "lecture", "all", LECTURE_HALLS))
    for course, subjects in courses.items():
        for subject in subjects:
            for group in COURSES[course]:
                classes.append(_Class(term, (group,), subject, "practice", "all", CLASSROOMS))
    for course, subjects in courses.items():
        for subject in subjects:
            if not SUBJECTS[subject].has_labs:
                continue
            for g, group in enumerate(COURSES[course]):
                parity = "odd" if g % 2 == 0 else "even"
                classes.append(_Class(term, (group,), subject, "lab", parity, LAB_ROOMS))
    return classes


def _place(term: str) -> list[tuple[_Class, int, int, str]]:
    """`(class, weekday, slot, room)` for every class of the term, without clashes."""
    grid = _Grid()
    per_day: dict[tuple[str, int], int] = {}  # (group, day) -> classes that day
    subject_days: set[tuple[str, str, int]] = set()  # (group, subject, day)
    placed = []
    for item in _classes(term):
        teacher = SUBJECTS[item.subject].teacher
        candidates = sorted(
            ((day, slot) for day in WEEKDAYS for slot in range(len(SLOTS))),
            key=lambda c: (
                # Not the same subject twice a day, then the lightest day, then early.
                any((g, item.subject, c[0]) in subject_days for g in item.groups),
                max(per_day.get((g, c[0]), 0) for g in item.groups),
                c[1],
                c[0],
            ),
        )
        for day, slot in candidates:
            if not all(grid.free(day, slot, f"g:{g}", item.parity) for g in item.groups):
                continue
            if not grid.free(day, slot, f"t:{teacher}", item.parity):
                continue
            room = next(
                (r for r in item.rooms if grid.free(day, slot, f"r:{r}", item.parity)), None
            )
            if room is None:
                continue
            for g in item.groups:
                grid.take(day, slot, f"g:{g}", item.parity)
                per_day[(g, day)] = per_day.get((g, day), 0) + 1
                subject_days.add((g, item.subject, day))
            grid.take(day, slot, f"t:{teacher}", item.parity)
            grid.take(day, slot, f"r:{room}", item.parity)
            placed.append((item, day, slot, room))
            break
        else:  # pragma: no cover - the data above always fits
            raise RuntimeError(f"no slot for {item}")
    return placed


def lessons() -> list[dict[str, str]]:
    rows = []
    for term in TERMS:
        for item, day, slot, room in _place(term["code"]):
            starts_at, ends_at = SLOTS[slot]
            building = LABS if item.lesson_type == "lab" else MAIN
            for group in item.groups:
                rows.append(
                    {
                        "term_code": term["code"],
                        "group_code": group,
                        "subject_code": item.subject,
                        "teacher_login": SUBJECTS[item.subject].teacher,
                        "weekday": str(day),
                        "starts_at": starts_at,
                        "ends_at": ends_at,
                        "week_parity": item.parity,
                        "type": item.lesson_type,
                        "building": building,
                        "room": room,
                    }
                )
    return rows


def sheets() -> Sheets:
    """All rows of the demo university, keyed by import sheet name."""
    staff = [
        {"login": login, "full_name": name, "role": "teacher", "faculty_code": ""}
        for login, name in TEACHERS.items()
    ]
    staff += [
        {"login": login, "full_name": name, "role": "curator", "faculty_code": ""}
        for login, name in CURATORS.items()
    ]
    staff.append(
        {
            "login": DEAN_OFFICE[0],
            "full_name": DEAN_OFFICE[1],
            "role": "dean_office",
            "faculty_code": FACULTY["code"],
        }
    )
    return {
        "terms": [dict(term) for term in TERMS],
        "faculties": [dict(FACULTY)],
        "departments": [dict(d) for d in DEPARTMENTS],
        "staff": staff,
        "groups": [
            {
                "code": group,
                "department_code": "SE",
                "curator_login": curator,
                "admission_year": str(ADMISSION_YEARS[group[:5]]),
            }
            for group, (curator, _) in GROUPS.items()
        ],
        "subjects": [
            {"code": code, "name": info.name, "department_code": info.department}
            for code, info in SUBJECTS.items()
        ],
        "students": [
            {"login": login, "full_name": name, "group_code": group}
            for login, name, group in students()
        ],
        "rooms": [{"building": building, "name": name} for building, name in ROOMS],
        "lessons": lessons(),
    }
