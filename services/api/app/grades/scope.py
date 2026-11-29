"""Row scope of grades (AS2 rules applied to B3).

| Relation | Sees | Writes |
|:---|:---|:---|
| MEMBER (student, group leader) | own grades only, not the group's | nothing |
| TEACHES | their subjects' grades of a group in a term | own lessons, their milestones |
| CURATES, FACULTY | grades of their groups | nothing (unless they also teach) |
| ALL (rectorate, admin) | every grade of the university | admin only, with a reason |

The write rule lives in `app/api/grades.py`; only the university admin writes outside
TEACHES (ruling 2026-11-12), and the platform admin never reaches a tenant session.
"""

from sqlalchemy import ColumnElement, false, or_, select, true

from app.auth.deps import Principal
from app.grades.models import Grade
from app.structure.models import Department, FacultyStaff, Lesson, StudyGroup
from app.structure.scope import Relation, relations_of


def teaches(user: Principal) -> ColumnElement[bool]:
    """Condition on `Grade`: the person has a lesson of this subject with this group in
    this term."""
    return (
        select(Lesson.id)
        .where(
            Lesson.teacher_id == user.account_id,
            Lesson.group_id == Grade.group_id,
            Lesson.subject_id == Grade.subject_id,
            Lesson.term_id == Grade.term_id,
        )
        .exists()
    )


def visible_grades(user: Principal) -> ColumnElement[bool]:
    """Condition on `Grade`: grades the person may read."""
    relations = relations_of(user)
    if Relation.ALL in relations:
        return true()
    conditions: list[ColumnElement[bool]] = []
    if Relation.MEMBER in relations:
        conditions.append(Grade.student_id == user.account_id)
    if Relation.TEACHES in relations:
        conditions.append(teaches(user))
    if Relation.CURATES in relations:
        conditions.append(
            Grade.group_id.in_(
                select(StudyGroup.id).where(StudyGroup.curator_id == user.account_id)
            )
        )
    if Relation.FACULTY in relations:
        conditions.append(
            Grade.group_id.in_(
                select(StudyGroup.id)
                .join(Department, Department.id == StudyGroup.department_id)
                .join(FacultyStaff, FacultyStaff.faculty_id == Department.faculty_id)
                .where(FacultyStaff.user_id == user.account_id)
            )
        )
    return or_(*conditions) if conditions else false()


def writes_everywhere(user: Principal) -> bool:
    return user.role == "university_admin"


def may_teach(user: Principal) -> bool:
    return Relation.TEACHES in relations_of(user)
