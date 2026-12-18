"""Demo server only: staff sign in without TOTP (owner's decision for the defense)."""

from collections.abc import Iterator
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.auth.realm import PLATFORM, USERS
from app.settings import Settings, get_settings

URL = "postgresql://nova_app@db/nova"


@pytest.mark.parametrize("environment", ["production", "development", "staging"])
def test_the_switch_is_refused_outside_the_demo(environment: str) -> None:
    with pytest.raises(ValidationError, match="DEMO_STAFF_WITHOUT_TOTP"):
        Settings(database_url=URL, environment=environment, demo_staff_without_totp=True)


def test_the_switch_is_off_by_default() -> None:
    assert Settings(database_url=URL, environment="demo").demo_staff_without_totp is False


@pytest.fixture
def totp_off(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("ENVIRONMENT", "demo")
    monkeypatch.setenv("DEMO_STAFF_WITHOUT_TOTP", "true")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.mark.usefixtures("totp_off")
def test_staff_need_no_code_but_the_platform_admin_still_does() -> None:
    for role in ("teacher", "curator", "dean_office", "rectorate", "university_admin"):
        assert USERS.requires_totp(SimpleNamespace(role=role)) is False
    assert PLATFORM.requires_totp(SimpleNamespace()) is True


def test_without_the_switch_staff_need_the_code() -> None:
    get_settings.cache_clear()
    try:
        assert USERS.requires_totp(SimpleNamespace(role="teacher")) is True
        assert USERS.requires_totp(SimpleNamespace(role="student")) is False
    finally:
        get_settings.cache_clear()
