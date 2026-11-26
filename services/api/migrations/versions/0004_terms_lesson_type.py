"""Schedule (B2): academic terms, lessons belong to a term, lesson type.

Existing lessons become lectures (the type was not recorded before) and move into one
backfilled term per university, code `TERM-1`. Its real dates are unknown, so it starts
on the Monday of the week the first lesson was loaded and lasts 18 weeks; the university
admin corrects the dates by importing a `terms` row with the same code.

The downgrade drops terms. Lessons that differ only by their term cannot coexist under
the old key, so it keeps the lesson of the latest term and deletes the others.

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-13
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role

BACKFILL_TERM_CODE = "TERM-1"
BACKFILL_TERM_NAME = "Timetable loaded before terms"
BACKFILL_TERM_DAYS = 18 * 7 - 1  # 18 full weeks, Monday to Sunday

OLD_SLOT = ["university_id", "group_id", "subject_id", "weekday", "starts_at", "week_parity"]
NEW_SLOT = ["university_id", "term_id", *OLD_SLOT[1:]]


def _as_table_owner(statement: str, *tables: str) -> None:
    """Run data SQL over the rows of every university in `tables`.

    `FORCE ROW LEVEL SECURITY` hides all rows from the migration role (no university is
    set), so it is lifted for this one statement and put back inside the same transaction.
    """
    for table in tables:
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
    op.execute(statement)
    for table in tables:
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")


def upgrade() -> None:
    op.create_table(
        "terms",
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "university_id",
            sa.Uuid(),
            server_default=sa.text("current_university_id()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("ends_on > starts_on", name=op.f("ck_terms_date_range")),
        sa.ForeignKeyConstraint(
            ["university_id"],
            ["universities.id"],
            name=op.f("fk_terms_university_id_universities"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_terms")),
        sa.UniqueConstraint("university_id", "code", name="uq_terms_code"),
        sa.UniqueConstraint("university_id", "id", name="uq_terms_tenant_id"),
    )
    op.create_index(op.f("ix_terms_university_id"), "terms", ["university_id"], unique=False)

    op.add_column(
        "lessons",
        sa.Column(
            "lesson_type", sa.String(length=16), server_default=sa.text("'lecture'"), nullable=False
        ),
    )
    op.create_check_constraint(
        op.f("ck_lessons_lesson_type"), "lessons", "lesson_type IN ('lecture', 'practice', 'lab')"
    )
    op.add_column("lessons", sa.Column("term_id", sa.Uuid(), nullable=True))

    # One term per university that already has lessons. `terms` has no RLS yet.
    _as_table_owner(
        f"""
        INSERT INTO terms (university_id, code, name, starts_on, ends_on)
        SELECT university_id,
               '{BACKFILL_TERM_CODE}',
               '{BACKFILL_TERM_NAME}',
               date_trunc('week', min(created_at) AT TIME ZONE 'UTC')::date,
               date_trunc('week', min(created_at) AT TIME ZONE 'UTC')::date
                   + {BACKFILL_TERM_DAYS}
        FROM lessons
        GROUP BY university_id
        """,
        "lessons",
    )
    _as_table_owner(
        f"""
        UPDATE lessons SET term_id = terms.id FROM terms
        WHERE terms.university_id = lessons.university_id
          AND terms.code = '{BACKFILL_TERM_CODE}'
        """,
        "lessons",
    )
    enable_tenant_rls("terms", APP_ROLE)

    op.alter_column("lessons", "term_id", nullable=False)
    op.create_foreign_key(
        "fk_lessons_term_id_same_university",
        "lessons",
        "terms",
        ["university_id", "term_id"],
        ["university_id", "id"],
        ondelete="RESTRICT",
    )
    op.create_index(op.f("ix_lessons_term_id"), "lessons", ["term_id"], unique=False)
    op.drop_constraint("uq_lessons_slot", "lessons", type_="unique")
    op.create_unique_constraint("uq_lessons_slot", "lessons", NEW_SLOT)


def downgrade() -> None:
    # The old key has no term: of the lessons that differ only by term keep the one of
    # the latest term.
    _as_table_owner(
        """
        DELETE FROM lessons WHERE id IN (
            SELECT id FROM (
                SELECT l.id, row_number() OVER (
                    PARTITION BY l.university_id, l.group_id, l.subject_id, l.weekday,
                                 l.starts_at, l.week_parity
                    ORDER BY t.starts_on DESC, l.created_at DESC, l.id
                ) AS position
                FROM lessons l JOIN terms t ON t.id = l.term_id
            ) ranked WHERE position > 1
        )
        """,
        "lessons",
        "terms",
    )
    op.drop_constraint("uq_lessons_slot", "lessons", type_="unique")
    op.create_unique_constraint("uq_lessons_slot", "lessons", OLD_SLOT)
    op.drop_index(op.f("ix_lessons_term_id"), table_name="lessons")
    op.drop_constraint("fk_lessons_term_id_same_university", "lessons", type_="foreignkey")
    op.drop_column("lessons", "term_id")
    op.drop_constraint(op.f("ck_lessons_lesson_type"), "lessons", type_="check")
    op.drop_column("lessons", "lesson_type")
    disable_tenant_rls("terms", APP_ROLE)
    op.drop_index(op.f("ix_terms_university_id"), table_name="terms")
    op.drop_table("terms")
