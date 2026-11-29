"""Password hashing (Argon2id), password policy and generated temporary passwords."""

import secrets
import unicodedata
from functools import lru_cache
from typing import Final

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# OWASP Password Storage Cheat Sheet: Argon2id, m=19 MiB, t=2, p=1.
ARGON2_MEMORY_KIB: Final = 19_456
ARGON2_TIME_COST: Final = 2
ARGON2_PARALLELISM: Final = 1

MIN_LENGTH: Final = 12
MAX_LENGTH: Final = 128

# No look-alike characters (0/O, 1/l/I), so a temporary password can be read aloud.
_TEMP_ALPHABET: Final = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
TEMP_PASSWORD_LENGTH: Final = 16

_hasher = PasswordHasher(
    time_cost=ARGON2_TIME_COST,
    memory_cost=ARGON2_MEMORY_KIB,
    parallelism=ARGON2_PARALLELISM,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)


def _normalize(password: str) -> str:
    return unicodedata.normalize("NFKC", password)


def hash_password(password: str) -> str:
    return _hasher.hash(_normalize(password))


@lru_cache
def _dummy_hash() -> str:
    return hash_password(secrets.token_urlsafe(32))


def verify_password(password_hash: str | None, password: str) -> bool:
    """Constant-work check: with no hash (unknown account) a dummy hash is verified."""
    target = password_hash or _dummy_hash()
    try:
        ok = _hasher.verify(target, _normalize(password))
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
    return ok and password_hash is not None


def needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def warm_up() -> None:
    """Compute the dummy hash at startup, not on the first unknown login."""
    _dummy_hash()


def password_problem(password: str, login: str) -> str | None:
    """A stable error code when the password is not acceptable, else None.

    Length only, no composition rules (NIST SP 800-63B).
    """
    normalized = _normalize(password)
    if len(normalized) < MIN_LENGTH:
        return "password_too_short"
    if len(normalized) > MAX_LENGTH:
        return "password_too_long"
    if normalized.strip().lower() == login.strip().lower():
        return "password_matches_login"
    return None


def generate_temporary_password() -> str:
    return "".join(secrets.choice(_TEMP_ALPHABET) for _ in range(TEMP_PASSWORD_LENGTH))
