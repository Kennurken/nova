"""One row per student who has filled in anything; no row means an empty profile."""

import uuid
from datetime import datetime
from typing import Any, Final

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin

ABOUT_MAX: Final = 500
PROJECTS_MAX: Final = 6


class StudentProfile(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "student_profiles"
    __table_args__ = (
        UniqueConstraint("university_id", "student_id", name="uq_student_profiles_student"),
        ForeignKeyConstraint(
            ["university_id", "student_id"],
            ["users.university_id", "users.id"],
            name="fk_student_profiles_student_id_same_university",
            ondelete="CASCADE",
        ),
        CheckConstraint("octet_length(photo) <= 100000", name="photo_size"),
        CheckConstraint(
            "jsonb_typeof(projects) = 'array' AND jsonb_array_length(projects) <= 6",
            name="projects",
        ),
    )

    student_id: Mapped[uuid.UUID] = mapped_column()
    about: Mapped[str] = mapped_column(String(ABOUT_MAX), server_default=text("''"))
    photo: Mapped[bytes | None] = mapped_column(LargeBinary)  # JPEG without metadata
    # Handles, not links (contacts.py). Hidden until the student shows them.
    github: Mapped[str | None] = mapped_column(String(100))
    linkedin: Mapped[str | None] = mapped_column(String(100))
    telegram: Mapped[str | None] = mapped_column(String(100))
    whatsapp: Mapped[str | None] = mapped_column(String(100))
    github_public: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    linkedin_public: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    telegram_public: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    whatsapp_public: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # [{"title": str, "about": str, "url": str | null}]
    projects: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, server_default=text("'[]'::jsonb")
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
