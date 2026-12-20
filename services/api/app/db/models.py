"""Tables of step B0: the tenant registry and one example tenant table."""

from sqlalchemy import CheckConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin


class University(UuidPkMixin, TimestampMixin, Base):
    """The tenant registry. Not a tenant table itself: it has no `university_id`.

    RLS is enabled (not forced): the app role may only SELECT, and only the row of the
    current university. Creating universities is a platform operation (step B1).
    """

    __tablename__ = "universities"

    slug: Mapped[str] = mapped_column(String(63), unique=True)
    name: Mapped[str] = mapped_column(String(255))


class Building(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """Smallest real tenant table: a campus building of one university.

    Chosen to prove RLS because it holds no personal data or grades, has many rows per
    university, and later steps need it anyway (rooms in the schedule B2, floor plans B6).
    """

    __tablename__ = "buildings"
    __table_args__ = (
        UniqueConstraint("university_id", "name"),
        # Target of tenant-consistent foreign keys: (university_id, building_id).
        UniqueConstraint("university_id", "id", name="uq_buildings_tenant_id"),
        # The link goes into an `href` on the campus map.
        CheckConstraint("maps_url LIKE 'https://%'", name="maps_url_https"),
    )

    name: Mapped[str] = mapped_column(String(255))
    # The building's point on a public map (2GIS); NULL: not set, the map shows no link.
    maps_url: Mapped[str | None] = mapped_column(String(512), nullable=True)


# Register the auth (B1), structure (B2), grades (B3), leads (DEMO-B5), profiles (DF5),
# bookings (DF2), shop (DF7) and peer help (DF12) tables on the same metadata.
from app.auth import models as _auth_models  # noqa: E402, F401
from app.bookings import models as _booking_models  # noqa: E402, F401
from app.grades import models as _grades_models  # noqa: E402, F401
from app.help import models as _help_models  # noqa: E402, F401
from app.leads import models as _leads_models  # noqa: E402, F401
from app.profiles import models as _profile_models  # noqa: E402, F401
from app.shop import models as _shop_models  # noqa: E402, F401
from app.structure import models as _structure_models  # noqa: E402, F401
