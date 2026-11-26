"""Application settings, read from environment variables (and `.env` for local runs)."""

from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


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
    db_app_role: str = "zofu_app"

    redis_url: str = "redis://localhost:6379/0"

    @field_validator("database_url", "migration_database_url")
    @classmethod
    def _async_driver(cls, value: str | None) -> str | None:
        return to_async_url(value) if value else value

    @property
    def migrations_url(self) -> str:
        return self.migration_database_url or self.database_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
