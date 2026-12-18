"""Queries behind the rating (DF6). Tenant isolation is RLS, like everywhere else."""

import uuid
from typing import Any

from sqlalchemy import ColumnElement, Select, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal
from app.auth.models import User
from app.grades.models import Grade
from app.ratings.rules import LOW_AVERAGE, MIN_GRADES, Score
from app.structure.models import GroupMember, StudyGroup
from app.structure.scope import visible_groups


def average_points() -> ColumnElement[Any]:
    """The average of the grades the query groups, rounded to one decimal: the journal's
    number. The rating and the peer help (DF12) both count with it."""
    return func.round(func.avg(Grade.points), 1)


async def group_scores(db: AsyncSession, group_id: uuid.UUID, term_id: uuid.UUID) -> list[Score]:
    """Every member of the group with the average of the term, graded or not."""
    rows = await db.execute(
        select(User.id, User.full_name, func.count(Grade.id), average_points())
        .select_from(GroupMember)
        .join(User, User.id == GroupMember.student_id)
        .outerjoin(Grade, and_(Grade.student_id == User.id, Grade.term_id == term_id))
        .where(GroupMember.group_id == group_id)
        .group_by(User.id, User.full_name)
    )
    return [Score(student_id=r[0], full_name=r[1], grades=r[2], average=r[3]) for r in rows]


def _my_departments(user: Principal) -> Select[Any]:
    """Departments of the groups the person may read."""
    return select(StudyGroup.department_id).where(visible_groups(user))


def department_best(user: Principal) -> Select[Any]:
    """`(term_id, department_id, student_id, average)` of the best student of each
    department the person works with, in each term. Equal averages give several rows."""
    ranked = (
        select(
            Grade.term_id,
            StudyGroup.department_id,
            Grade.student_id,
            average_points().label("average"),
            func.rank()
            .over(
                partition_by=(Grade.term_id, StudyGroup.department_id),
                order_by=average_points().desc(),
            )
            .label("place"),
        )
        .join(GroupMember, GroupMember.student_id == Grade.student_id)
        .join(StudyGroup, StudyGroup.id == GroupMember.group_id)
        .where(StudyGroup.department_id.in_(_my_departments(user)))
        .group_by(Grade.term_id, StudyGroup.department_id, Grade.student_id)
        .having(func.count(Grade.id) >= MIN_GRADES, average_points() >= LOW_AVERAGE)
        .subquery()
    )
    return select(
        ranked.c.term_id, ranked.c.department_id, ranked.c.student_id, ranked.c.average
    ).where(ranked.c.place == 1)


async def is_department_best(db: AsyncSession, user: Principal, student_id: uuid.UUID) -> bool:
    """The home page names this student to `user` as the best of a department in some term,
    so the link from there must open."""
    best = department_best(user).subquery()
    row = await db.execute(select(best.c.student_id).where(best.c.student_id == student_id))
    return row.first() is not None
