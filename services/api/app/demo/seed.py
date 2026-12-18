"""`python -m app.cli seed-demo`: the fictional demo university in one command.

Idempotent. The university and its admin are found by slug and login; the structure
goes through the import engine, whose natural keys make a second run change nothing.

Credentials are set only for accounts this run created (or for every demo account with
`reset_credentials`): one shared demo password, no forced change, and a TOTP secret for
each role that requires the second factor. They are returned once to be printed and
are never stored anywhere else. Refuses to run outside development unless forced.
"""

import asyncio
import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any, Final

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import service
from app.auth.deps import Principal
from app.auth.models import User
from app.auth.realm import USERS, audit, transaction
from app.auth.roles import totp_required
from app.bookings.models import PairSlot
from app.db.session import allow_long_transaction
from app.demo import data, grades
from app.grades import chain
from app.grades.models import CLASS, Grade
from app.profiles.models import StudentProfile
from app.security import passwords, totp
from app.settings import get_settings
from app.structure.imports import engine
from app.structure.imports.spec import SHEETS_BY_NAME, ParsedFile, Row
from app.structure.models import GroupMember, Lesson, Room, Subject, Term

SAFE_ENVIRONMENTS: Final = frozenset({"development", "test"})
SEED_AGENT: Final = "seed-demo"  # user_agent of the grade events this command writes


class NotAllowedHere(SystemExit):
    pass


@dataclass(frozen=True)
class DemoAccount:
    login: str
    role: str
    totp_uri: str | None  # otpauth:// for an authenticator app, None if no TOTP

    def __repr__(self) -> str:  # the URI holds the secret
        return f"DemoAccount(login={self.login!r}, role={self.role!r})"


@dataclass
class SeedResult:
    university_id: uuid.UUID
    university_created: bool
    counts: dict[str, engine.Counts]
    grades_created: int = 0
    password: str | None = None  # None: no account got new credentials
    accounts: list[DemoAccount] = field(default_factory=list)


def check_environment(*, force: bool) -> None:
    environment = get_settings().environment
    if environment not in SAFE_ENVIRONMENTS and not force:
        raise NotAllowedHere(
            f"seed-demo writes a fictional university; ENVIRONMENT={environment!r} is not"
            " development. Pass --i-know-this-is-not-prod to run it anyway."
        )


def parsed_file() -> ParsedFile:
    """The demo rows as if they came from an uploaded workbook."""
    rows = data.sheets()
    sheets = {
        name: [
            Row(number, {column: values.get(column, "") for column in spec.column_names})
            for number, values in enumerate(rows[name], start=2)
        ]
        for name, spec in SHEETS_BY_NAME.items()
        if name in rows
    }
    digest = hashlib.sha256(json.dumps(rows, ensure_ascii=False, sort_keys=True).encode())
    return ParsedFile(format="xlsx", sha256=digest.hexdigest(), sheets=sheets)


async def _university() -> tuple[uuid.UUID, bool]:
    async with transaction(None) as db:
        found = (
            await db.execute(
                text("SELECT id FROM platform_list_universities() WHERE slug = :s"),
                {"s": data.SLUG},
            )
        ).scalar_one_or_none()
        if found is not None:
            return uuid.UUID(str(found)), False
        created = (
            await db.execute(select(func.platform_create_university(data.SLUG, data.NAME)))
        ).scalar_one()
        return uuid.UUID(str(created)), True


async def _admin(university_id: uuid.UUID) -> User:
    async with transaction(university_id) as db:
        admin = (
            await db.execute(select(User).where(User.login == data.ADMIN_LOGIN))
        ).scalar_one_or_none()
        if admin is None:
            # The platform function issues a temporary password; the demo one replaces it.
            temporary = passwords.generate_temporary_password()
            await db.execute(
                select(
                    func.platform_create_university_admin(
                        university_id,
                        data.ADMIN_LOGIN,
                        passwords.hash_password(temporary),
                        None,
                    )
                )
            )
            admin = (
                await db.execute(select(User).where(User.login == data.ADMIN_LOGIN))
            ).scalar_one()
        if admin.full_name != data.ADMIN_NAME:
            admin.full_name = data.ADMIN_NAME
            await db.flush()
        db.expunge(admin)
        return admin


def _set_credentials(user: User, password_hash: str) -> DemoAccount:
    user.password_hash = password_hash
    user.must_change_password = False
    user.password_changed_at = datetime.now(UTC)
    if not totp_required(user.role):  # type: ignore[arg-type]
        user.totp_secret = None
        user.totp_enabled_at = None
        user.totp_last_counter = None
        return DemoAccount(user.login, user.role, None)
    user.totp_secret = totp.new_secret()
    user.totp_enabled_at = datetime.now(UTC)
    user.totp_last_counter = None
    user.recovery_code_hashes = []
    return DemoAccount(user.login, user.role, totp.provisioning_uri(user.totp_secret, user.login))


async def _seed_grades(db: AsyncSession, university_id: uuid.UUID, today: date) -> int:
    """Add the demo grades that are missing, each with its audit event. Returns how many.

    Grades already there are left as they are, even when their points differ from the
    rules in `app/demo/grades.py`: a grade changed during a rehearsal stays changed.
    The event names the teacher of the class as the author and `seed-demo` as the user
    agent, and keeps the real time of the run: the log never pretends to be older.
    """
    until = min(today, grades.GRADES_UNTIL)
    codes = [engine.normalize_code(t["code"]) for t in data.TERMS]
    terms = (await db.execute(select(Term).where(Term.code.in_(codes)))).scalars().all()
    students: dict[uuid.UUID, list[tuple[uuid.UUID, str]]] = {}
    members = await db.execute(
        select(GroupMember.group_id, User.id, User.login)
        .join(User, User.id == GroupMember.student_id)
        .order_by(User.login)
    )
    for group_id, student_id, login in members:
        students.setdefault(group_id, []).append((student_id, login))
    # Points are keyed by subject code, not id: every database gets the same demo.
    subject_codes = {row.id: row.code for row in await db.execute(select(Subject.id, Subject.code))}
    new: list[tuple[Grade, uuid.UUID]] = []  # the grade and the teacher who set it
    when: dict[uuid.UUID, date] = {}  # milestone grade -> the day it reads as set
    for term in sorted(terms, key=lambda t: t.starts_on):
        lessons = (
            (await db.execute(select(Lesson).where(Lesson.term_id == term.id).order_by(Lesson.id)))
            .scalars()
            .all()
        )
        taken: set[tuple[Any, ...]] = set()
        for g in (await db.execute(select(Grade).where(Grade.term_id == term.id))).scalars():
            if g.kind == CLASS:
                taken.add((g.student_id, g.lesson_id, g.held_on))
            else:
                taken.add((g.student_id, g.subject_id, g.kind))
        subject_teacher: dict[tuple[uuid.UUID, uuid.UUID], uuid.UUID] = {}
        for lesson in sorted(lessons, key=lambda x: x.lesson_type != "lecture"):
            subject_teacher.setdefault((lesson.group_id, lesson.subject_id), lesson.teacher_id)
        for lesson in lessons:
            days = grades.LessonDays(lesson.weekday, lesson.week_parity, lesson.lesson_type)
            for day in grades.class_days(days, term.starts_on, term.ends_on, until):
                key = (subject_codes[lesson.subject_id], lesson.lesson_type, day)
                for student_id, login in students.get(lesson.group_id, []):
                    if (student_id, lesson.id, day) in taken or not grades.graded_in_class(
                        login, *key
                    ):
                        continue
                    grade = Grade(
                        id=uuid.uuid4(),
                        student_id=student_id,
                        group_id=lesson.group_id,
                        term_id=term.id,
                        subject_id=lesson.subject_id,
                        kind=CLASS,
                        lesson_id=lesson.id,
                        held_on=day,
                        points=grades.points(login, *key),
                    )
                    new.append((grade, lesson.teacher_id))
        for kind in grades.milestones_due(term.starts_on, term.ends_on, until):
            for (group_id, subject_id), teacher_id in subject_teacher.items():
                for student_id, login in students.get(group_id, []):
                    if (student_id, subject_id, kind) in taken:
                        continue
                    grade = Grade(
                        id=uuid.uuid4(),
                        student_id=student_id,
                        group_id=group_id,
                        term_id=term.id,
                        subject_id=subject_id,
                        kind=kind,
                        lesson_id=None,
                        held_on=None,
                        points=grades.points(login, subject_codes[subject_id], kind),
                    )
                    new.append((grade, teacher_id))
                    when[grade.id] = grades.milestone_day(term.starts_on, term.ends_on, kind)
    if not new:
        return 0
    teacher_ids = {teacher_id for _, teacher_id in new}
    roles = {
        row.id: row.role
        for row in await db.execute(select(User.id, User.role).where(User.id.in_(teacher_ids)))
    }
    # The log reads like a term: classes by date, the midterms after them.
    new.sort(
        key=lambda item: (
            item[0].held_on or min(when[item[0].id], until),
            item[0].kind != CLASS,
        )
    )
    await chain.lock(db, university_id)  # before touching grades, as the API does
    db.add_all([grade for grade, _ in new])
    await db.flush()
    await chain.append_many(
        db,
        university_id,
        [
            {
                "grade_id": grade.id,
                "student_id": grade.student_id,
                "group_id": grade.group_id,
                "term_id": grade.term_id,
                "subject_id": grade.subject_id,
                "kind": grade.kind,
                "lesson_id": grade.lesson_id,
                "held_on": grade.held_on,
                "old_points": None,
                "new_points": grade.points,
                "actor_id": teacher_id,
                "actor_role": roles[teacher_id],
                "reason": None,
                "ip": None,
                "user_agent": SEED_AGENT,
            }
            for grade, teacher_id in new
        ],
    )
    return len(new)


async def _seed_profiles(db: AsyncSession) -> None:
    """Profiles of `data.PROFILES`. One a student has already saved stays as it is."""
    for login, profile in data.PROFILES.items():
        values: dict[str, Any] = {"about": profile["about"], "projects": profile["projects"]}
        for name, contact in profile["contacts"].items():
            values[name] = contact["value"]
            values[f"{name}_public"] = contact["public"]
        student_id = await db.scalar(select(User.id).where(User.login == login))
        await db.execute(
            insert(StudentProfile)
            .values(student_id=student_id, **values)
            .on_conflict_do_nothing(constraint="uq_student_profiles_student")
        )


async def _seed_rooms(db: AsyncSession) -> None:
    """The pair grid and room capacities for booking (DF2, DF10). A grid row or a
    capacity someone already set stays as it is."""
    for number, (starts_at, ends_at) in enumerate(data.SLOTS, start=1):
        await db.execute(
            insert(PairSlot)
            .values(
                number=number,
                starts_at=datetime.strptime(starts_at, "%H:%M").time(),
                ends_at=datetime.strptime(ends_at, "%H:%M").time(),
            )
            .on_conflict_do_nothing(constraint="uq_pair_slots_number")
        )
    for room in (await db.execute(select(Room).where(Room.capacity.is_(None)))).scalars():
        room.capacity = data.room_capacity(room.name)


async def _issue_credentials(
    db: AsyncSession,
    result: SeedResult,
    admin: User,
    created: set[str],
    *,
    reset_credentials: bool,
) -> None:
    if reset_credentials:
        # Only the accounts this file defines: anything added by hand is left alone.
        logins = data.logins()
    else:
        logins = set(created)
        if admin.must_change_password:  # a fresh admin has the platform's temporary one
            logins.add(data.ADMIN_LOGIN)
    if not logins:
        return
    users = list(
        (
            await db.execute(
                select(User).where(User.login.in_(logins)).order_by(User.role, User.login)
            )
        ).scalars()
    )
    result.password = passwords.generate_temporary_password()
    password_hash = await asyncio.to_thread(passwords.hash_password, result.password)
    for user in users:
        result.accounts.append(_set_credentials(user, password_hash))
        # New credentials end every old session, as an admin password reset does.
        await service.revoke_sessions(db, USERS, user.id, "demo_credentials_reset")
        audit(
            db,
            USERS,
            "demo_credentials_set",
            subject_id=user.id,
            actor_id=admin.id,
            actor_kind="cli",
        )


async def seed_demo(
    *, reset_credentials: bool = False, force: bool = False, today: date | None = None
) -> SeedResult:
    """Load the demo university. `today` caps the grades (the real date by default)."""
    check_environment(force=force)
    university_id, university_created = await _university()
    admin = await _admin(university_id)
    actor = Principal(
        kind="user",
        account_id=admin.id,
        session_id=uuid.uuid4(),  # no real session: the import only records the actor
        university_id=university_id,
        role=admin.role,
        login=admin.login,
    )
    async with transaction(university_id) as db:
        # Bulk work under the app role: hundreds of password hashes in the import and
        # thousands of grade rows below outlast its per-request limits (OPT-007).
        await allow_long_transaction(db)
        applied = await engine.apply(
            db, parsed_file(), actor=actor, client=None, file_name="seed-demo"
        )
        result = SeedResult(university_id, university_created, applied.counts)
        await _issue_credentials(
            db,
            result,
            admin,
            {c.login for c in applied.credentials},
            reset_credentials=reset_credentials,
        )
        await _seed_profiles(db)
        await _seed_rooms(db)
    # Its own transaction: the grades need the structure committed above.
    async with transaction(university_id) as db:
        await allow_long_transaction(db)
        result.grades_created = await _seed_grades(db, university_id, today or date.today())
    return result


def report(result: SeedResult) -> str:
    """What the operator sees. Credentials appear here and nowhere else."""
    lines = [
        f"demo university '{data.SLUG}' ({result.university_id})"
        + (" created" if result.university_created else " already there"),
    ]
    for sheet, counts in result.counts.items():
        lines.append(
            f"  {sheet}: {counts.created} created, {counts.updated} updated,"
            f" {counts.unchanged} unchanged"
        )
    lines.append(f"  grades: {result.grades_created} created, each with its audit event")
    if result.password is None:
        lines.append(
            "no new accounts: credentials were shown when they were created."
            " Run with --reset-credentials to issue new ones."
        )
        return "\n".join(lines) + "\n"
    lines += [
        "",
        f"university slug: {data.SLUG}",
        f"password for every account below (shown once): {result.password}",
        f"accounts with new credentials: {len(result.accounts)}",
        "",
        "second factor (add to an authenticator app):",
    ]
    lines += [f"  {a.login} ({a.role}): {a.totp_uri}" for a in result.accounts if a.totp_uri]
    students = [a.login for a in result.accounts if a.totp_uri is None]
    if students:
        lines += ["", f"without TOTP: {len(students)} accounts, e.g. {', '.join(students[:3])}"]
    return "\n".join(lines) + "\n"
