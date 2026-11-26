"""TOTP (RFC 6238) second factor and single-use recovery codes."""

import hashlib
import secrets
import time
from typing import Final

import pyotp

ISSUER: Final = "Zofu"
PERIOD: Final = 30
RECOVERY_CODE_COUNT: Final = 10
_RECOVERY_ALPHABET: Final = "abcdefghjkmnpqrstuvwxyz23456789"


def new_secret() -> str:
    return pyotp.random_base32(length=32)


def provisioning_uri(secret: str, account: str) -> str:
    return pyotp.TOTP(secret, interval=PERIOD).provisioning_uri(name=account, issuer_name=ISSUER)


def accepted_counter(secret: str, code: str, last_counter: int | None) -> int | None:
    """Time step of a valid code (one step of clock drift allowed), else None.

    A code at or before `last_counter` is refused, so an observed code cannot be replayed.
    """
    code = code.strip().replace(" ", "")
    if not (len(code) == 6 and code.isdigit()):
        return None
    totp = pyotp.TOTP(secret, interval=PERIOD)
    now = int(time.time())
    for drift in (0, -1, 1):
        counter = now // PERIOD + drift
        if last_counter is not None and counter <= last_counter:
            continue
        if secrets.compare_digest(totp.at(counter * PERIOD), code):
            return counter
    return None


def _normalize_recovery(code: str) -> str:
    return code.strip().lower().replace("-", "").replace(" ", "")


def hash_recovery_code(code: str) -> str:
    return hashlib.sha256(_normalize_recovery(code).encode()).hexdigest()


def new_recovery_codes() -> tuple[list[str], list[str]]:
    """(codes to show once, hashes to store). Each code is 10 characters, ~49 bits."""
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
    return codes, [hash_recovery_code(c) for c in codes]


def consume_recovery_code(stored: list[str], code: str) -> list[str] | None:
    """Remaining hashes after using `code`, or None if it is not a valid unused code."""
    wanted = hash_recovery_code(code)
    match = next((h for h in stored if secrets.compare_digest(h, wanted)), None)
    if match is None:
        return None
    return [h for h in stored if h != match]
