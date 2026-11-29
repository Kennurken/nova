"""Grades (B3) and the hash-chained grade audit log (AS3).

- `grades`: a class grade (lesson + date) or a milestone (midterm 1, midterm 2, exam) of
  a subject in a term, 0-100 points (ruling 2026-11-29, variant B). The app role may
  SELECT, INSERT and UPDATE, never DELETE.
- `grade_events`: append-only (SELECT and INSERT), one row per change, chained by hash
  per university (`app/grades/chain.py`).
- Two triggers on `grades`: the key of a grade never changes, and a deferred constraint
  trigger refuses to commit a new or changed grade without an event of the same
  transaction carrying the same points. So even a bug or a hand-written UPDATE through
  the app role cannot change a grade past the audit log.

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls, quote_ident
from app.settings import get_settings

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role

KINDS = "'class', 'midterm1', 'midterm2', 'exam'"

KEY_IMMUTABLE_FN = """
CREATE FUNCTION grades_key_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF ROW(NEW.university_id, NEW.student_id, NEW.group_id, NEW.term_id, NEW.subject_id,
           NEW.kind, NEW.lesson_id, NEW.held_on)
       IS DISTINCT FROM
       ROW(OLD.university_id, OLD.student_id, OLD.group_id, OLD.term_id, OLD.subject_id,
           OLD.kind, OLD.lesson_id, OLD.held_on) THEN
        RAISE EXCEPTION 'the key of grade % cannot change', OLD.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$
"""

REQUIRE_EVENT_FN = """
CREATE FUNCTION grades_require_event() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM grade_events e
        WHERE e.university_id = NEW.university_id
          AND e.grade_id = NEW.id
          AND e.new_points = NEW.points
          AND e.tx_id = (pg_current_xact_id())::text::bigint
    ) THEN
        RAISE EXCEPTION 'grade % changed without an audit event', NEW.id
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$
"""


def _tenant_columns() -> list[sa.Column[object]]:
    return [
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "university_id",
            sa.Uuid(),
            server_default=sa.text("current_university_id()"),
            nullable=False,
        ),
    ]


def _same_university(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{target}.university_id", f"{target}.id"],
        name=f"fk_{table}_{column}_same_university",
        ondelete="RESTRICT",
    )


def upgrade() -> None:
    op.create_unique_constraint("uq_lessons_tenant_id", "lessons", ["university_id", "id"])

    op.create_table(
        "grades",
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("term_id", sa.Uuid(), nullable=False),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("lesson_id", sa.Uuid(), nullable=True),
        sa.Column("held_on", sa.Date(), nullable=True),
        sa.Column("points", sa.SmallInteger(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        *_tenant_columns(),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("points BETWEEN 0 AND 100", name=op.f("ck_grades_points")),
        sa.CheckConstraint(f"kind IN ({KINDS})", name=op.f("ck_grades_kind")),
        sa.CheckConstraint(
            "(kind = 'class') = (lesson_id IS NOT NULL AND held_on IS NOT NULL)"
            " AND (kind = 'class' OR (lesson_id IS NULL AND held_on IS NULL))",
            name=op.f("ck_grades_class_has_lesson_and_date"),
        ),
        sa.ForeignKeyConstraint(
            ["university_id"],
            ["universities.id"],
            name=op.f("fk_grades_university_id_universities"),
            ondelete="RESTRICT",
        ),
        _same_university("grades", "student_id", "users"),
        _same_university("grades", "group_id", "study_groups"),
        _same_university("grades", "term_id", "terms"),
        _same_university("grades", "subject_id", "subjects"),
        _same_university("grades", "lesson_id", "lessons"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_grades")),
        sa.UniqueConstraint("university_id", "id", name="uq_grades_tenant_id"),
    )
    op.create_index(op.f("ix_grades_university_id"), "grades", ["university_id"], unique=False)
    op.create_index(op.f("ix_grades_student_id"), "grades", ["student_id"], unique=False)
    op.create_index(op.f("ix_grades_group_id"), "grades", ["group_id"], unique=False)
    op.create_index(op.f("ix_grades_lesson_id"), "grades", ["lesson_id"], unique=False)
    op.create_index(
        "uq_grades_class",
        "grades",
        ["university_id", "student_id", "lesson_id", "held_on"],
        unique=True,
        postgresql_where=sa.text("kind = 'class'"),
    )
    op.create_index(
        "uq_grades_milestone",
        "grades",
        ["university_id", "student_id", "term_id", "subject_id", "kind"],
        unique=True,
        postgresql_where=sa.text("kind <> 'class'"),
    )

    op.create_table(
        "grade_events",
        sa.Column("seq", sa.BigInteger(), nullable=False),
        sa.Column("grade_id", sa.Uuid(), nullable=False),
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("term_id", sa.Uuid(), nullable=False),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("lesson_id", sa.Uuid(), nullable=True),
        sa.Column("held_on", sa.Date(), nullable=True),
        sa.Column("old_points", sa.SmallInteger(), nullable=True),
        sa.Column("new_points", sa.SmallInteger(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=False),
        sa.Column("actor_role", sa.String(length=32), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=True),
        sa.Column("ip", sa.String(length=45), nullable=True),
        sa.Column("user_agent", sa.String(length=300), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "tx_id",
            sa.BigInteger(),
            server_default=sa.text("(pg_current_xact_id())::text::bigint"),
            nullable=False,
        ),
        sa.Column("prev_hash", sa.String(length=64), nullable=False),
        sa.Column("hash", sa.String(length=64), nullable=False),
        *_tenant_columns(),
        sa.CheckConstraint("seq >= 1", name=op.f("ck_grade_events_seq_positive")),
        sa.CheckConstraint(
            "new_points BETWEEN 0 AND 100 AND (old_points IS NULL OR old_points BETWEEN 0 AND 100)",
            name=op.f("ck_grade_events_points"),
        ),
        sa.ForeignKeyConstraint(
            ["university_id"],
            ["universities.id"],
            name=op.f("fk_grade_events_university_id_universities"),
            ondelete="RESTRICT",
        ),
        _same_university("grade_events", "grade_id", "grades"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_grade_events")),
        sa.UniqueConstraint("university_id", "seq", name="uq_grade_events_seq"),
    )
    op.create_index(
        op.f("ix_grade_events_university_id"), "grade_events", ["university_id"], unique=False
    )
    op.create_index(op.f("ix_grade_events_grade_id"), "grade_events", ["grade_id"], unique=False)

    enable_tenant_rls("grades", APP_ROLE)
    # A grade is a record: corrected, never deleted.
    op.execute(f"REVOKE DELETE ON grades FROM {quote_ident(APP_ROLE)}")
    enable_tenant_rls("grade_events", APP_ROLE, append_only=True)

    op.execute(KEY_IMMUTABLE_FN)
    op.execute(
        "CREATE TRIGGER grades_key_immutable BEFORE UPDATE ON grades"
        " FOR EACH ROW EXECUTE FUNCTION grades_key_immutable()"
    )
    op.execute(REQUIRE_EVENT_FN)
    op.execute(
        "CREATE CONSTRAINT TRIGGER grades_require_event AFTER INSERT OR UPDATE ON grades"
        " DEFERRABLE INITIALLY DEFERRED"
        " FOR EACH ROW EXECUTE FUNCTION grades_require_event()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER grades_require_event ON grades")
    op.execute("DROP FUNCTION grades_require_event()")
    op.execute("DROP TRIGGER grades_key_immutable ON grades")
    op.execute("DROP FUNCTION grades_key_immutable()")
    disable_tenant_rls("grade_events", APP_ROLE)
    op.drop_index(op.f("ix_grade_events_grade_id"), table_name="grade_events")
    op.drop_index(op.f("ix_grade_events_university_id"), table_name="grade_events")
    op.drop_table("grade_events")
    disable_tenant_rls("grades", APP_ROLE)
    op.drop_index("uq_grades_milestone", table_name="grades")
    op.drop_index("uq_grades_class", table_name="grades")
    op.drop_index(op.f("ix_grades_lesson_id"), table_name="grades")
    op.drop_index(op.f("ix_grades_group_id"), table_name="grades")
    op.drop_index(op.f("ix_grades_student_id"), table_name="grades")
    op.drop_index(op.f("ix_grades_university_id"), table_name="grades")
    op.drop_table("grades")
    op.drop_constraint("uq_lessons_tenant_id", "lessons", type_="unique")
