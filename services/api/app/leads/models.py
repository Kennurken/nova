"""Pilot requests from the public site (DEMO-B5, LND-071).

A platform table, not tenant data: there is no `university_id`, the request comes before
any university exists. Personal data: the contact's name, e-mail and optional phone, for
one purpose, to answer the request (docs/COMPLIANCE.md). No IP, user agent or token is
stored; the per-IP limit lives only in Redis.

The app role may only INSERT (migration 0006): the public endpoint cannot read requests
back, so a bug in it cannot leak them. Reading them is the platform admin's screen
(LND-095), which gets its own grant.
"""

from datetime import datetime
from typing import Final

from sqlalchemy import CheckConstraint, DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UuidPkMixin

CONTACT_ROLES: Final = ("rectorate", "it", "dean_office", "curator", "other")
LANGUAGES: Final = ("kk", "ru", "en")
# LND-072: new -> verified -> approved | rejected, plus expired and withdrawn.
STATUSES: Final = ("new", "verified", "approved", "rejected", "expired", "withdrawn")

NAME_MAX: Final = 200
CITY_MAX: Final = 100
URL_MAX: Final = 200
EMAIL_MAX: Final = 254
PHONE_MAX: Final = 32
COMMENT_MAX: Final = 2000
CONSENT_VERSION_MAX: Final = 32


def _one_of(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class PilotRequest(UuidPkMixin, Base):
    __tablename__ = "pilot_requests"
    __table_args__ = (
        CheckConstraint(_one_of("contact_role", CONTACT_ROLES), name="contact_role"),
        CheckConstraint(_one_of("language", LANGUAGES), name="language"),
        CheckConstraint(_one_of("status", STATUSES), name="status"),
    )

    university_name: Mapped[str] = mapped_column(String(NAME_MAX))
    city: Mapped[str] = mapped_column(String(CITY_MAX))
    website: Mapped[str | None] = mapped_column(String(URL_MAX))
    contact_name: Mapped[str] = mapped_column(String(NAME_MAX))
    contact_role: Mapped[str] = mapped_column(String(16))
    email: Mapped[str] = mapped_column(String(EMAIL_MAX))
    phone: Mapped[str | None] = mapped_column(String(PHONE_MAX))
    comment: Mapped[str | None] = mapped_column(String(COMMENT_MAX))
    language: Mapped[str] = mapped_column(String(2))
    status: Mapped[str] = mapped_column(String(16), server_default="new")
    # Which text of the consent the person ticked (L1), and when the server received it.
    consent_version: Mapped[str] = mapped_column(String(CONSENT_VERSION_MAX))
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
