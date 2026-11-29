"""Row scope (AS2): which structure rows a person may see or change.

Every function returns a SQL condition to put into the query itself. Endpoints never
load a row first and check it afterwards: a row outside the scope simply does not come
back, so "not yours" and "does not exist" are the same 404.

How a person is related to a group:

| Relation | Meaning |
|:---|:---|
| MEMBER | a student of the group (`group_members`) |
| TEACHES | has a lesson with the group (`lessons.teacher_id`) |
| CURATES | the curator of the group (`study_groups.curator_id`) |
| FACULTY | works in the dean's office of the group's faculty (`faculty_staff`) |
| ALL | every group of the university |

`RELATIONS` says which relations count for each role. Nothing is inherited from junior
roles implicitly: a curator who also teaches is listed with both.
"""

from enum import StrEnum
from typing import Final

from sqlalchemy import ColumnElement, false, or_, select, true

from app.auth.deps import Principal
from app.auth.roles import UniversityRole
from app.structure.models import (
    Department,
    FacultyStaff,
    GroupMember,
    Lesson,
    StudyGroup,
    Subject,
)


class Relation(StrEnum):
    MEMBER = "member"
    TEACHES = "teaches"
    CURATES = "curates"
    FACULTY = "faculty"
    ALL = "all"


RELATIONS: Final[dict[UniversityRole, frozenset[Relation]]] = {
    "student": frozenset({Relation.MEMBER}),
    "group_leader": frozenset({Relation.MEMBER}),
    "teacher": frozenset({Relation.TEACHES}),
    "curator": frozenset({Relation.CURATES, Relation.TEACHES}),
    "dean_office": frozenset({Relation.FACULTY, Relation.TEACHES}),
    "rectorate": frozenset({Relation.ALL}),
    "university_admin": frozenset({Relation.ALL}),
}

# Who sees the logins in a group roster (the rest see names only).
ROSTER_LOGIN_RELATIONS: Final = frozenset({Relation.CURATES, Relation.FACULTY, Relation.ALL})
# Who may appoint the curator of a group.
CURATOR_ASSIGN_RELATIONS: Final = frozenset({Relation.FACULTY, Relation.ALL})


def relations_of(user: Principal) -> frozenset[Relation]:
    for role, relations in RELATIONS.items():
        if role == user.role:
            return relations
    return frozenset()  # unknown role: no rows


def _faculty_departments(user: Principal) -> ColumnElement[bool]:
    """Departments of the faculty the person's dean's office belongs to."""
    return Department.faculty_id.in_(
        select(FacultyStaff.faculty_id).where(FacultyStaff.user_id == user.account_id)
    )


def _groups_by(user: Principal, relations: frozenset[Relation]) -> ColumnElement[bool]:
    """Condition on `StudyGroup`: related to the person through any of `relations`."""
    if Relation.ALL in relations:
        return true()
    conditions: list[ColumnElement[bool]] = []
    if Relation.MEMBER in relations:
        conditions.append(
            StudyGroup.id.in_(
                select(GroupMember.group_id).where(GroupMember.student_id == user.account_id)
            )
        )
    if Relation.TEACHES in relations:
        conditions.append(
            StudyGroup.id.in_(select(Lesson.group_id).where(Lesson.teacher_id == user.account_id))
        )
    if Relation.CURATES in relations:
        conditions.append(StudyGroup.curator_id == user.account_id)
    if Relation.FACULTY in relations:
        conditions.append(
            StudyGroup.department_id.in_(select(Department.id).where(_faculty_departments(user)))
        )
    return or_(*conditions) if conditions else false()


def visible_groups(user: Principal) -> ColumnElement[bool]:
    """Condition on `StudyGroup`: groups the person may read (with the roster)."""
    return _groups_by(user, relations_of(user))


def curator_assignable_groups(user: Principal) -> ColumnElement[bool]:
    """Condition on `StudyGroup`: groups whose curator the person may appoint."""
    return _groups_by(user, relations_of(user) & CURATOR_ASSIGN_RELATIONS)


def sees_roster_logins(user: Principal) -> ColumnElement[bool]:
    """Condition on `StudyGroup`: groups where the person sees logins, not only names."""
    return _groups_by(user, relations_of(user) & ROSTER_LOGIN_RELATIONS)


def visible_lessons(user: Principal) -> ColumnElement[bool]:
    """Condition on `Lesson`.

    A teacher sees the lessons they give, not the whole timetable of the groups they
    teach. Students, curators and the dean's office see the full timetable of their groups.
    """
    relations = relations_of(user)
    if Relation.ALL in relations:
        return true()
    conditions: list[ColumnElement[bool]] = []
    if Relation.TEACHES in relations:
        conditions.append(Lesson.teacher_id == user.account_id)
    whole_timetable = relations - {Relation.TEACHES}
    if whole_timetable:
        conditions.append(
            Lesson.group_id.in_(select(StudyGroup.id).where(_groups_by(user, whole_timetable)))
        )
    return or_(*conditions) if conditions else false()


def visible_subjects(user: Principal) -> ColumnElement[bool]:
    """Condition on `Subject`: subjects of the lessons the person sees, plus the subjects
    of the faculty's departments for the dean's office."""
    relations = relations_of(user)
    if Relation.ALL in relations:
        return true()
    conditions: list[ColumnElement[bool]] = [
        Subject.id.in_(select(Lesson.subject_id).where(visible_lessons(user)))
    ]
    if Relation.FACULTY in relations:
        conditions.append(
            Subject.department_id.in_(select(Department.id).where(_faculty_departments(user)))
        )
    return or_(*conditions)
