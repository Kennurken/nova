"""Year of admission of a study group (DF4): the course a student is on.

The course is not stored, because it changes every September: it is counted from the year
the group was admitted (`app/structure/courses.py`). Existing groups get NULL, "not
known", and the cabinet then shows no course; the university admin fills the year by
importing the `groups` sheet with the same codes.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("study_groups", sa.Column("admission_year", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        op.f("ck_study_groups_admission_year"),
        "study_groups",
        "admission_year BETWEEN 1990 AND 2100",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_study_groups_admission_year"), "study_groups", type_="check")
    op.drop_column("study_groups", "admission_year")
