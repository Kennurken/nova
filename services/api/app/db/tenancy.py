"""Tenant isolation: the per-transaction setting and the migration helpers.

How it works:
- The current university lives in the custom setting `app.university_id`. It is set with
  `set_config(..., is_local => true)`, so it ends with the transaction and never leaks to
  the next user of a pooled connection.
- `current_university_id()` reads it; an unset or empty value yields NULL.
- Every tenant table has `ENABLE` + `FORCE ROW LEVEL SECURITY` and one policy for all
  commands: `USING (university_id = current_university_id())` and the same `WITH CHECK`.
  NULL never equals anything, so without a tenant nothing is visible and nothing can be
  written (fail closed), and a row cannot be inserted into or moved to another university.
"""

from typing import Final

from alembic import op

TENANT_SETTING: Final = "app.university_id"
CURRENT_UNIVERSITY_FN: Final = "current_university_id"
CURRENT_UNIVERSITY_SQL: Final = f"{CURRENT_UNIVERSITY_FN}()"
TENANT_POLICY: Final = "tenant_isolation"

CREATE_CURRENT_UNIVERSITY_FN: Final = f"""
CREATE FUNCTION {CURRENT_UNIVERSITY_FN}() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT nullif(pg_catalog.current_setting('{TENANT_SETTING}', true), '')::uuid $$
"""

DROP_CURRENT_UNIVERSITY_FN: Final = f"DROP FUNCTION {CURRENT_UNIVERSITY_FN}()"


def quote_ident(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def tenant_rls_statements(table: str, app_role: str, *, append_only: bool = False) -> list[str]:
    """SQL that turns a table with a `university_id` column into a tenant table."""
    t, role = quote_ident(table), quote_ident(app_role)
    check = f"university_id = {CURRENT_UNIVERSITY_SQL}"
    privileges = "SELECT, INSERT" if append_only else "SELECT, INSERT, UPDATE, DELETE"
    return [
        f"ALTER TABLE {t} ENABLE ROW LEVEL SECURITY",
        f"ALTER TABLE {t} FORCE ROW LEVEL SECURITY",
        f"CREATE POLICY {TENANT_POLICY} ON {t} FOR ALL USING ({check}) WITH CHECK ({check})",
        f"GRANT {privileges} ON {t} TO {role}",
    ]


def enable_tenant_rls(table: str, app_role: str, *, append_only: bool = False) -> None:
    """Call from a migration right after `op.create_table` for every tenant table.

    `append_only=True` (audit logs) grants the app role only SELECT and INSERT.
    """
    for statement in tenant_rls_statements(table, app_role, append_only=append_only):
        op.execute(statement)


def disable_tenant_rls(table: str, app_role: str) -> None:
    t, role = quote_ident(table), quote_ident(app_role)
    op.execute(f"REVOKE ALL ON {t} FROM {role}")
    op.execute(f"DROP POLICY IF EXISTS {TENANT_POLICY} ON {t}")
    op.execute(f"ALTER TABLE {t} NO FORCE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {t} DISABLE ROW LEVEL SECURITY")
