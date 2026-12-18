"""Application settings, read from environment variables (and `.env` for local runs)."""

import re
from functools import lru_cache
from typing import Final, Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.security.cloudflare import CLOUDFLARE_NETWORKS
from app.security.cors import parse_origins

DEFAULT_STATEMENT_TIMEOUT: Final = "15s"
DEFAULT_LOCK_TIMEOUT: Final = "5s"
DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT: Final = "10s"
DEFAULT_BULK_TIMEOUT: Final = "120s"

# A Postgres duration: a number with an optional unit (no unit means milliseconds).
_PG_DURATION: Final = re.compile(r"[0-9]+(?:ms|s|min|h)?")


def check_pg_duration(value: str) -> str:
    """`value` if it is a plain Postgres duration such as `15s`, `500ms` or `0` (off)."""
    if not _PG_DURATION.fullmatch(value):
        raise ValueError("expected a Postgres duration such as 15s, 500ms, 2min or 0")
    return value


def to_async_url(url: str) -> str:
    """Accept a plain `postgresql://` URL and switch it to the asyncpg driver."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix) :]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"

    # The application role: not a superuser, does not own tables, no BYPASSRLS.
    database_url: str = Field(min_length=1)
    # The owner role that runs migrations. Falls back to DATABASE_URL only for tooling
    # convenience; the app itself never uses it.
    migration_database_url: str | None = None
    # Name of the application role that migrations grant table privileges to.
    db_app_role: str = "nova_app"
    # Limits set on the application role by `app/db/bootstrap.py` (OPT-007), in Postgres
    # duration syntax. A runaway query, a lock queue or a forgotten open transaction
    # cannot hold a connection of the small pool for long.
    db_statement_timeout: str = DEFAULT_STATEMENT_TIMEOUT
    db_lock_timeout: str = DEFAULT_LOCK_TIMEOUT
    db_idle_in_transaction_timeout: str = DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT
    # The one raised limit for bulk work in a single transaction (structure import,
    # seed-demo), set with SET LOCAL: see `app/db/session.py:allow_long_transaction`.
    db_bulk_timeout: str = DEFAULT_BULK_TIMEOUT

    redis_url: str = "redis://localhost:6379/0"

    # Whose forwarding header to trust for the client IP (app/security/client_ip.py):
    # "none" (the API faces clients directly) or "cloudflare" (CF-Connecting-IP, only
    # from a peer inside cloudflare_networks).
    trusted_proxy: Literal["none", "cloudflare"] = "none"
    cloudflare_networks: tuple[str, ...] = CLOUDFLARE_NETWORKS

    # Origins of the web app allowed to call the API from a browser (DF8), comma-separated,
    # e.g. "https://nova-demo-delta.vercel.app". Empty: same-origin only. See app/security/cors.py.
    cors_origins: str = ""

    # Auth (B1/AS1). The signing key is required to serve requests; migrations and tools
    # do not need it. At least 32 random bytes, e.g. `openssl rand -base64 48`.
    jwt_signing_key: SecretStr | None = None
    jwt_issuer: str = "nova-api"
    access_token_ttl_seconds: int = Field(default=600, ge=60, le=3600)
    challenge_ttl_seconds: int = Field(default=300, ge=60, le=900)
    refresh_idle_ttl_days: int = Field(default=30, ge=1, le=90)
    refresh_absolute_ttl_days: int = Field(default=90, ge=1, le=365)
    # Attempt limiting: failures per window, per account and per client IP.
    login_window_seconds: int = 900
    login_max_failures_per_account: int = 10
    login_max_failures_per_ip: int = 50
    # Public pilot request form (DEMO-B5, LND-080): accepted requests per IP per window.
    leads_max_per_ip: int = 5
    leads_window_seconds: int = 3600
    totp_max_failures: int = 5
    # Owner's decision for the defense (2026-12-18): staff of a university sign in with the
    # password alone on the demo server. Refused in any environment but "demo", and the
    # platform admin keeps TOTP. Accounts that already have TOTP must have it cleared too
    # (docs/ops/deploy.md), otherwise they are still asked for the code.
    demo_staff_without_totp: bool = False

    # Structure import (B2). Hard limits on what one uploaded file may cost the server.
    import_max_bytes: int = Field(default=2 * 1024 * 1024, ge=1024, le=20 * 1024 * 1024)
    import_max_rows_per_sheet: int = Field(default=2000, ge=1, le=20000)

    @field_validator("database_url", "migration_database_url")
    @classmethod
    def _async_driver(cls, value: str | None) -> str | None:
        return to_async_url(value) if value else value

    @field_validator(
        "db_statement_timeout",
        "db_lock_timeout",
        "db_idle_in_transaction_timeout",
        "db_bulk_timeout",
    )
    @classmethod
    def _pg_duration(cls, value: str) -> str:
        return check_pg_duration(value)

    @field_validator("cors_origins")
    @classmethod
    def _plain_origins(cls, value: str) -> str:
        parse_origins(value)  # raises on wildcards, paths and plaintext hosts
        return value

    @model_validator(mode="after")
    def _totp_off_only_in_demo(self) -> "Settings":
        if self.demo_staff_without_totp and self.environment != "demo":
            raise ValueError("DEMO_STAFF_WITHOUT_TOTP is allowed only with ENVIRONMENT=demo")
        return self

    @property
    def allowed_origins(self) -> tuple[str, ...]:
        return parse_origins(self.cors_origins)

    @property
    def migrations_url(self) -> str:
        return self.migration_database_url or self.database_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
