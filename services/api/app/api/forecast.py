"""A student's final-grade forecast (DF9).

`GET /students/me/forecast?term_id=`: for every subject of my group in the term, my two
midterms, the admission rating, my exam if it is graded, and the lowest exam score for
each letter. The scale (weights, pass mark, letters) comes with the answer, so the exam
slider in the web app does only arithmetic and never hard-codes the rules.

Only my own grades: the student is the caller, the rows are filtered by my id. How the
final grade is counted is in `app/grades/final.py` (owner's ruling 2026-12-17).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select

from app.api.ratings import require_term
from app.auth.deps import Principal, TenantSession
from app.auth.permissions import Permission, permit
from app.errors import ErrorBody
from app.grades import final
from app.grades.models import MILESTONE_KINDS, Grade
from app.structure.models import GroupMember, Lesson, Subject

router = APIRouter(
    prefix="/students",
    tags=["grades"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

Student = Annotated[Principal, Depends(permit(Permission.FORECAST_READ))]


class LetterOut(BaseModel):
    letter: str
    from_score: int  # lowest final score of the letter


class ScaleOut(BaseModel):
    admission_weight: float
    exam_weight: float
    pass_mark: int
    letters: list[LetterOut]  # best first


class NeedOut(BaseModel):
    letter: str
    exam: int | None  # lowest exam points for this letter or better; None: out of reach


class SubjectForecast(BaseModel):
    subject_id: uuid.UUID
    subject_name: str
    midterm1: int | None
    midterm2: int | None
    admission: float | None  # None until both midterms are graded
    admitted: bool
    exam: int | None
    final: float | None  # only once the exam is graded
    letter: str | None
    needed: list[NeedOut]  # empty until the admission is known


class ForecastOut(BaseModel):
    term_id: uuid.UUID
    scale: ScaleOut
    subjects: list[SubjectForecast]


SCALE = ScaleOut(
    admission_weight=float(final.ADMISSION_WEIGHT),
    exam_weight=float(final.EXAM_WEIGHT),
    pass_mark=final.PASS_MARK,
    letters=[LetterOut(letter=name, from_score=lowest) for lowest, name in final.LETTERS],
)


def _subject(subject_id: uuid.UUID, name: str, milestones: dict[str, int]) -> SubjectForecast:
    midterm1, midterm2 = milestones.get("midterm1"), milestones.get("midterm2")
    exam = milestones.get("exam")
    rating = final.admission(midterm1, midterm2)
    final_score: float | None = None
    grade_letter: str | None = None
    needed: list[NeedOut] = []
    if rating is not None:
        needed = [NeedOut(letter=n.letter, exam=n.exam) for n in final.needed_exam(rating)]
        if exam is not None:
            final_score = float(final.final_score(rating, exam))
            grade_letter = final.letter(rating, exam)
    return SubjectForecast(
        subject_id=subject_id,
        subject_name=name,
        midterm1=midterm1,
        midterm2=midterm2,
        admission=float(rating) if rating is not None else None,
        admitted=final.admitted(rating),
        exam=exam,
        final=final_score,
        letter=grade_letter,
        needed=needed,
    )


@router.get("/me/forecast", summary="My final grade per subject and what the exam needs")
async def my_forecast(term_id: uuid.UUID, user: Student, db: TenantSession) -> ForecastOut:
    await require_term(db, term_id)
    my_groups = select(GroupMember.group_id).where(GroupMember.student_id == user.account_id)
    subjects = (
        await db.execute(
            select(Subject.id, Subject.name)
            .where(
                Subject.id.in_(
                    select(Lesson.subject_id).where(
                        Lesson.term_id == term_id, Lesson.group_id.in_(my_groups)
                    )
                )
            )
            .order_by(Subject.name, Subject.id)
        )
    ).all()
    milestones: dict[uuid.UUID, dict[str, int]] = {}
    rows = await db.execute(
        select(Grade.subject_id, Grade.kind, Grade.points).where(
            Grade.student_id == user.account_id,
            Grade.term_id == term_id,
            Grade.kind.in_(MILESTONE_KINDS),
        )
    )
    for subject_id, kind, points in rows:
        milestones.setdefault(subject_id, {})[kind] = points
    return ForecastOut(
        term_id=term_id,
        scale=SCALE,
        subjects=[_subject(s.id, s.name, milestones.get(s.id, {})) for s in subjects],
    )
