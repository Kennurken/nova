"""Unit tests for the AS1 primitives: no database needed."""

import time
import uuid

import pyotp
import pytest
from argon2 import PasswordHasher

from app.errors import ApiError
from app.security import passwords, tokens, totp


def test_argon2id_owasp_parameters() -> None:
    hashed = passwords.hash_password("correct horse battery")
    assert hashed.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert passwords.verify_password(hashed, "correct horse battery")
    assert not passwords.verify_password(hashed, "wrong horse battery")
    assert not passwords.needs_rehash(hashed)


def test_weaker_hash_needs_rehash() -> None:
    weak = PasswordHasher(time_cost=1, memory_cost=8192, parallelism=1).hash("x" * 12)
    assert passwords.needs_rehash(weak)


def test_unknown_account_never_verifies() -> None:
    assert not passwords.verify_password(None, "anything at all")


def test_password_policy() -> None:
    assert passwords.password_problem("short", "ivan") == "password_too_short"
    assert passwords.password_problem("x" * 129, "ivan") == "password_too_long"
    login = "Ivan.Petrov.1"
    assert passwords.password_problem(login.lower(), login) == "password_matches_login"
    assert passwords.password_problem("a long enough phrase", "ivan") is None


def test_temporary_password_is_random_and_valid() -> None:
    first, second = passwords.generate_temporary_password(), passwords.generate_temporary_password()
    assert first != second
    assert passwords.password_problem(first, "login") is None


def test_access_token_roundtrip_and_tamper() -> None:
    claims = tokens.AccessClaims("user", uuid.uuid4(), uuid.uuid4(), uuid.uuid4())
    token = tokens.issue_access_token(claims, "teacher")
    assert tokens.decode_access_token(token) == claims
    with pytest.raises(ApiError) as err:
        tokens.decode_access_token(token[:-2] + ("AA" if token[-2:] != "AA" else "BB"))
    assert err.value.code == "invalid_token"


def test_challenge_token_is_not_an_access_token() -> None:
    challenge = tokens.issue_challenge_token(
        tokens.ChallengeClaims("platform", uuid.uuid4(), None, "totp", "abc")
    )
    with pytest.raises(ApiError):
        tokens.decode_access_token(challenge)
    with pytest.raises(ApiError):
        tokens.decode_challenge_token(challenge, "password_change")
    assert tokens.decode_challenge_token(challenge, "totp").purpose == "totp"


def test_user_token_without_university_is_rejected() -> None:
    bad = tokens.issue_access_token(
        tokens.AccessClaims("user", uuid.uuid4(), uuid.uuid4(), None), "student"
    )
    with pytest.raises(ApiError):
        tokens.decode_access_token(bad)


def test_refresh_token_format() -> None:
    uni, sid = uuid.uuid4(), uuid.uuid4()
    token = tokens.new_refresh_token(uni, sid)
    parsed = tokens.parse_refresh_token(token.encode())
    assert (parsed.university_id, parsed.session_id) == (uni, sid)
    assert (
        tokens.parse_refresh_token(tokens.new_refresh_token(None, sid).encode()).university_id
        is None
    )
    for bad in ("", "a.b", "p.not-a-uuid.secret", f"p.{sid}.short"):
        with pytest.raises(ApiError):
            tokens.parse_refresh_token(bad)


def test_totp_accepts_current_code_once() -> None:
    secret = totp.new_secret()
    code = pyotp.TOTP(secret).now()
    counter = totp.accepted_counter(secret, code, None)
    assert counter is not None
    assert abs(counter - int(time.time()) // 30) <= 1
    assert totp.accepted_counter(secret, code, counter) is None  # replay refused
    assert totp.accepted_counter(secret, "000000" if code != "000000" else "111111", None) is None
    assert totp.accepted_counter(secret, "12345", None) is None


def test_recovery_codes_are_single_use() -> None:
    codes, hashes = totp.new_recovery_codes()
    assert len(codes) == len(set(codes)) == 10
    remaining = totp.consume_recovery_code(hashes, codes[0].upper())
    assert remaining is not None
    assert len(remaining) == 9
    assert totp.consume_recovery_code(remaining, codes[0]) is None


def test_weak_or_missing_signing_key_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.settings import get_settings

    for value in ("", "too-short"):
        monkeypatch.setenv("JWT_SIGNING_KEY", value)
        get_settings.cache_clear()
        with pytest.raises(tokens.SigningKeyMissingError):
            tokens.signing_key()
    monkeypatch.undo()
    get_settings.cache_clear()
    assert len(tokens.signing_key()) >= tokens.MIN_KEY_BYTES
