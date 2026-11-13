"""Roles. Names and order match `packages/types/src/roles.ts` (a test checks it)."""

from typing import Final, Literal, get_args

UniversityRole = Literal[
    "student",
    "group_leader",
    "teacher",
    "curator",
    "dean_office",
    "rectorate",
    "university_admin",
]
# Junior to senior: a later role is senior to an earlier one.
UNIVERSITY_ROLES: Final[tuple[UniversityRole, ...]] = get_args(UniversityRole)

PLATFORM_ADMIN: Final = "platform_admin"

# TOTP is mandatory for teacher and above (docs/SECURITY_MODEL.md) and for the platform.
TOTP_REQUIRED_FROM: Final[UniversityRole] = "teacher"

# Only the platform assigns or removes the university admin role.
ADMIN_ASSIGNED_ONLY_BY_PLATFORM: Final[UniversityRole] = "university_admin"


def rank(role: UniversityRole) -> int:
    return UNIVERSITY_ROLES.index(role)


def is_at_least(role: UniversityRole, minimum: UniversityRole) -> bool:
    return rank(role) >= rank(minimum)


def totp_required(role: UniversityRole) -> bool:
    return is_at_least(role, TOTP_REQUIRED_FROM)
