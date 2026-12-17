"""Student profiles (DF5): about, photo, contacts with their visibility, projects.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role
TABLE = "student_profiles"
SERVICES = ("github", "linkedin", "telegram", "whatsapp")


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("about", sa.String(length=500), server_default=sa.text("''"), nullable=False),
        sa.Column("photo", sa.LargeBinary(), nullable=True),
        *(sa.Column(name, sa.String(length=100), nullable=True) for name in SERVICES),
        *(
            sa.Column(
                f"{name}_public", sa.Boolean(), server_default=sa.text("false"), nullable=False
            )
            for name in SERVICES
        ),
        sa.Column(
            "projects",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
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
        sa.CheckConstraint(
            "octet_length(photo) <= 100000", name=op.f("ck_student_profiles_photo_size")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(projects) = 'array' AND jsonb_array_length(projects) <= 6",
            name=op.f("ck_student_profiles_projects"),
        ),
        sa.ForeignKeyConstraint(
            ["university_id"],
            ["universities.id"],
            name=op.f("fk_student_profiles_university_id_universities"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "student_id"],
            ["users.university_id", "users.id"],
            name="fk_student_profiles_student_id_same_university",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_student_profiles")),
        sa.UniqueConstraint("university_id", "student_id", name="uq_student_profiles_student"),
    )
    op.create_index(op.f("ix_student_profiles_university_id"), TABLE, ["university_id"])
    enable_tenant_rls(TABLE, APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls(TABLE, APP_ROLE)
    op.drop_table(TABLE)
