"""Permissions (AS2): one explicit table of who may do what, checked on every request.

Two layers, both required:

1. `permit(Permission.X)` on the endpoint: may this *role* use the endpoint at all?
   The answer is the `GRANTS` table below, nothing is inherited implicitly.
2. A scope filter in the query (`app/structure/scope.py`): which *rows* may this person
   see or change? A row outside the scope is answered exactly like a missing row (404),
   so ids of other people's data cannot be probed.

Tenant isolation (another university) is below both layers: Postgres RLS.
The platform admin holds no permission here and never reaches a tenant session.

`tests/test_permissions.py` fails if any route is left without an access declaration.
"""

from collections.abc import Awaitable, Callable
from enum import StrEnum
from typing import Final

from app.auth.deps import FORBIDDEN, CurrentUser, Principal
from app.auth.roles import UNIVERSITY_ROLES, UniversityRole


class Permission(StrEnum):
    # Reference data without personal data: faculties, departments, buildings, rooms.
    DIRECTORY_READ = "directory:read"
    # Scoped by row: see app/structure/scope.py.
    GROUPS_READ = "groups:read"
    SUBJECTS_READ = "subjects:read"
    LESSONS_READ = "lessons:read"
    GROUP_CURATOR_ASSIGN = "groups:assign_curator"
    LESSONS_DELETE = "lessons:delete"
    STRUCTURE_IMPORT = "structure:import"
    # Grades (B3): rows scoped by app/grades/scope.py.
    GRADES_READ = "grades:read"
    GRADES_WRITE = "grades:write"
    GRADES_CHAIN_VERIFY = "grades:verify_chain"
    # Student search and card (DEMO-B4): rows scoped by app/structure/scope.py.
    STUDENTS_SEARCH = "students:search"
    # A student's own place of study (DF4): group, course, department, faculty, curator.
    STUDY_PLACE_READ = "study_place:read"
    # Student profiles (DF5): reading is scoped by row, editing is one's own only.
    PROFILES_READ = "profiles:read"
    PROFILE_EDIT = "profile:edit"
    # Rating (DF6): a group's, scoped by row, and the best student of each department.
    RATING_READ = "rating:read"
    DEPARTMENT_BEST_READ = "rating:department_best"
    # Room booking (DF2): occupancy is seen by all, booking is for staff who hold classes.
    BOOKINGS_READ = "bookings:read"
    ROOMS_BOOK = "rooms:book"
    # DF9: a student's own final-grade forecast, and the staff's "whose average fell".
    FORECAST_READ = "forecast:read"
    # DF15: my own new grades, live.
    GRADES_LIVE = "grades:live"
    GRADE_SIGNALS_READ = "grades:signals"
    # DF7: a student's own shop: balance, purchases, what they wear. One's own only.
    SHOP_USE = "shop:use"
    # DF12: peer help. A student marks, confirms and declines their own marks; the staff
    # read a group's marks (scoped by row) and some of them revoke a mark.
    HELP_USE = "help:use"
    HELP_GROUP_READ = "help:group_read"
    HELP_REVOKE = "help:revoke"
    # B6: drawing floor plans in the map editor (U5). Reading them is DIRECTORY_READ.
    MAP_EDIT = "map:edit"


_EVERYONE: Final = frozenset(UNIVERSITY_ROLES)
STUDENTS: Final[frozenset[UniversityRole]] = frozenset({"student", "group_leader"})
_ADMIN: Final[frozenset[UniversityRole]] = frozenset({"university_admin"})

GRANTS: Final[dict[Permission, frozenset[UniversityRole]]] = {
    Permission.DIRECTORY_READ: _EVERYONE,
    Permission.GROUPS_READ: _EVERYONE,
    Permission.SUBJECTS_READ: _EVERYONE,
    Permission.LESSONS_READ: _EVERYONE,
    # The dean's office appoints curators inside its faculty (docs/PRODUCT.md).
    Permission.GROUP_CURATOR_ASSIGN: frozenset({"dean_office", "rectorate", "university_admin"}),
    Permission.LESSONS_DELETE: _ADMIN,
    Permission.STRUCTURE_IMPORT: _ADMIN,
    Permission.GRADES_READ: _EVERYONE,
    # Teaching roles write grades of their own lessons; the university admin corrects any
    # grade with a reason (ruling 2026-11-12). Rectorate reads only.
    Permission.GRADES_WRITE: frozenset({"teacher", "curator", "dean_office", "university_admin"}),
    Permission.GRADES_CHAIN_VERIFY: frozenset({"rectorate", "university_admin"}),
    # Those who see logins in a roster: the curator, the dean's office, the rectorate and
    # the admin. Teachers and students read rosters through /structure/groups.
    Permission.STUDENTS_SEARCH: frozenset(
        {"curator", "dean_office", "rectorate", "university_admin"}
    ),
    Permission.STUDY_PLACE_READ: STUDENTS,
    Permission.PROFILES_READ: _EVERYONE,
    Permission.PROFILE_EDIT: STUDENTS,
    # A student gets the podium and their own row, the rest of the group comes hidden.
    Permission.RATING_READ: _EVERYONE,
    Permission.DEPARTMENT_BEST_READ: frozenset(
        {"teacher", "dean_office", "rectorate", "university_admin"}
    ),
    Permission.BOOKINGS_READ: _EVERYONE,
    Permission.ROOMS_BOOK: frozenset({"teacher", "curator", "university_admin"}),
    Permission.FORECAST_READ: STUDENTS,
    Permission.GRADES_LIVE: STUDENTS,
    # Everyone who already sees the group's averages in the rating, minus the students.
    Permission.GRADE_SIGNALS_READ: frozenset(
        {"teacher", "curator", "dean_office", "rectorate", "university_admin"}
    ),
    Permission.SHOP_USE: STUDENTS,
    Permission.HELP_USE: STUDENTS,
    # Those who see the group's averages in the rating, minus the students.
    Permission.HELP_GROUP_READ: frozenset(
        {"teacher", "curator", "dean_office", "rectorate", "university_admin"}
    ),
    # The curator of the group or a teacher of the subject in it (checked by row in
    # app/api/help.py), and the admin; the dean's office and the rectorate only read.
    Permission.HELP_REVOKE: frozenset({"teacher", "curator", "university_admin"}),
    # The admin only for now; whether the rectorate edits too is Ken's call (docs/plans/U5.md).
    Permission.MAP_EDIT: _ADMIN,
}

# Marker attribute on dependencies produced by `permit`, read by the route coverage test.
PERMISSION_ATTR: Final = "__nova_permission__"


def allowed(role: str, permission: Permission) -> bool:
    return role in GRANTS[permission]


def permit(permission: Permission) -> Callable[[Principal], Awaitable[Principal]]:
    """Dependency: a university person whose role holds `permission`, else 403."""

    async def check(user: CurrentUser) -> Principal:
        if not allowed(user.role, permission):
            raise FORBIDDEN
        return user

    setattr(check, PERMISSION_ATTR, permission)
    return check
