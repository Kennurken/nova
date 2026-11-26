"""${message}

Revision ID: ${up_revision}
Revises: ${down_revision | comma,n}
Create Date: ${create_date}

A new tenant table: inherit `TenantMixin` in the model, then call
`enable_tenant_rls("<table>", APP_ROLE)` right after `op.create_table(...)`.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
${imports if imports else ""}
from app.db.tenancy import disable_tenant_rls, enable_tenant_rls  # noqa: F401
from app.settings import get_settings

revision: str = ${repr(up_revision)}
down_revision: str | None = ${repr(down_revision)}
branch_labels: str | Sequence[str] | None = ${repr(branch_labels)}
depends_on: str | Sequence[str] | None = ${repr(depends_on)}

APP_ROLE = get_settings().db_app_role


def upgrade() -> None:
    ${upgrades if upgrades else "pass"}


def downgrade() -> None:
    ${downgrades if downgrades else "pass"}
