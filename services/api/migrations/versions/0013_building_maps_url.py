"""Exact address of a campus building: a link to its point on a public map (2GIS).

Existing buildings get NULL, "not set", and the campus map then shows no address link.
The link goes into an `href`, so the database itself takes https addresses only.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("buildings", sa.Column("maps_url", sa.String(length=512), nullable=True))
    op.create_check_constraint(
        op.f("ck_buildings_maps_url_https"), "buildings", "maps_url LIKE 'https://%'"
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_buildings_maps_url_https"), "buildings", type_="check")
    op.drop_column("buildings", "maps_url")
