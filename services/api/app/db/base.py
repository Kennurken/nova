"""Declarative base and the tenant mixin.

Every table that holds university data inherits `TenantMixin`. The matching migration
must call `app.db.tenancy.enable_tenant_rls(<table>)`; `tests/test_rls_coverage.py`
fails if any table with a `university_id` column is left without Row-Level Security.
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, MetaData, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column

from app.db.tenancy import CURRENT_UNIVERSITY_SQL

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UuidPkMixin:
    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, server_default=text("gen_random_uuid()")
    )


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TenantMixin:
    """Adds `university_id`, defaulting to the university of the current transaction.

    The default means application code never has to pass the tenant explicitly, and
    the RLS `WITH CHECK` clause rejects any other value.
    """

    @declared_attr
    def university_id(cls) -> Mapped[uuid.UUID]:
        return mapped_column(
            ForeignKey("universities.id", ondelete="RESTRICT"),
            index=True,
            server_default=text(CURRENT_UNIVERSITY_SQL),
        )
