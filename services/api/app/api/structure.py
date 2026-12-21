"""University structure: read endpoints and the few direct changes (B2, AS2).

Two checks on every endpoint: `permit(...)` says whether the role may use it at all, and
the scope conditions from `app/structure/scope.py` sit inside the queries, so a row
outside the caller's scope is never loaded and answers exactly like a missing row.
"""

import uuid
from datetime import UTC, date, datetime, time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import Row, Select, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import Permission, permit
from app.auth.realm import USERS, ClientInfo, audit
from app.bookings.models import RoomBooking
from app.db.models import Building
from app.errors import ApiError, ErrorBody
from app.grades.models import Grade
from app.structure.courses import course_on
from app.structure.models import (
    CODE_MAX,
    Department,
    Faculty,
    FloorPlan,
    GroupMember,
    Lesson,
    Room,
    StudyGroup,
    Subject,
    Term,
)
from app.structure.scope import (
    curator_assignable_groups,
    sees_roster_logins,
    visible_groups,
    visible_lessons,
    visible_subjects,
)
from app.structure.weeks import education_week, week_count

router = APIRouter(
    prefix="/structure",
    tags=["structure"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

NOT_FOUND = ApiError(404, "not_found", "Not found")

Limit = Annotated[int, Query(ge=1, le=500, description="Page size")]
Offset = Annotated[int, Query(ge=0, description="Rows to skip")]

DirectoryReader = Annotated[Principal, Depends(permit(Permission.DIRECTORY_READ))]
GroupsReader = Annotated[Principal, Depends(permit(Permission.GROUPS_READ))]
SubjectsReader = Annotated[Principal, Depends(permit(Permission.SUBJECTS_READ))]
LessonsReader = Annotated[Principal, Depends(permit(Permission.LESSONS_READ))]
CuratorAssigner = Annotated[Principal, Depends(permit(Permission.GROUP_CURATOR_ASSIGN))]
LessonDeleter = Annotated[Principal, Depends(permit(Permission.LESSONS_DELETE))]
MapEditor = Annotated[Principal, Depends(permit(Permission.MAP_EDIT))]


def _hhmm(value: time) -> str:
    return value.strftime("%H:%M")


# --- directory: faculties, departments, buildings, rooms -------------------------------


class FacultyOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str


class DepartmentOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    faculty_id: uuid.UUID


class BuildingOut(BaseModel):
    id: uuid.UUID
    name: str
    maps_url: str | None = None  # https link to its point on a public map; null when not set


class BuildingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, Field(min_length=1, max_length=255)]
    # The DB only accepts an https link (`maps_url_https`); checked here too, for a plain 422.
    maps_url: Annotated[str, Field(max_length=512, pattern=r"^https://")] | None = None


class RoomOut(BaseModel):
    id: uuid.UUID
    building_id: uuid.UUID
    name: str
    capacity: int | None = None  # seats; null when nobody measured the room


@router.get("/faculties", summary="Faculties of my university")
async def list_faculties(
    user: DirectoryReader, db: TenantSession, limit: Limit = 200, offset: Offset = 0
) -> list[FacultyOut]:
    rows = await db.execute(
        select(Faculty.id, Faculty.code, Faculty.name)
        .order_by(Faculty.code)
        .limit(limit)
        .offset(offset)
    )
    return [FacultyOut(id=r.id, code=r.code, name=r.name) for r in rows]


@router.get("/departments", summary="Departments, optionally of one faculty")
async def list_departments(
    user: DirectoryReader,
    db: TenantSession,
    faculty_id: uuid.UUID | None = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[DepartmentOut]:
    query = select(Department.id, Department.code, Department.name, Department.faculty_id)
    if faculty_id is not None:
        query = query.where(Department.faculty_id == faculty_id)
    rows = await db.execute(query.order_by(Department.code).limit(limit).offset(offset))
    return [DepartmentOut(id=r.id, code=r.code, name=r.name, faculty_id=r.faculty_id) for r in rows]


@router.get("/buildings", summary="Campus buildings")
async def list_buildings(
    user: DirectoryReader, db: TenantSession, limit: Limit = 200, offset: Offset = 0
) -> list[BuildingOut]:
    rows = await db.execute(
        select(Building.id, Building.name, Building.maps_url)
        .order_by(Building.name)
        .limit(limit)
        .offset(offset)
    )
    return [BuildingOut(id=r.id, name=r.name, maps_url=r.maps_url) for r in rows]


@router.post(
    "/buildings",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Add a campus building (university admin, audited)",
)
async def create_building(
    body: BuildingIn, user: MapEditor, db: TenantSession, request: Request
) -> BuildingOut:
    """An empty building, ready for rooms and a floor plan; its own university only."""
    building = Building(name=body.name, maps_url=body.maps_url)
    try:
        async with db.begin_nested():
            db.add(building)
            await db.flush()
    except IntegrityError as exc:
        raise ApiError(409, "conflict", "A building with this name exists") from exc
    audit(
        db,
        USERS,
        "building_created",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        building_id=str(building.id),
        name=building.name,
    )
    return BuildingOut(id=building.id, name=building.name, maps_url=building.maps_url)


async def _locked_building(db: AsyncSession, building_id: uuid.UUID) -> Building:
    building = (
        await db.execute(select(Building).where(Building.id == building_id).with_for_update())
    ).scalar_one_or_none()
    if building is None:
        raise NOT_FOUND
    return building


class BuildingUpdate(BaseModel):
    """Only the fields sent change. `maps_url: null` takes the link away."""

    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, Field(min_length=1, max_length=255)] | None = None
    maps_url: Annotated[str, Field(max_length=512, pattern=r"^https://")] | None = None

    @model_validator(mode="after")
    def _something(self) -> "BuildingUpdate":
        if not self.model_fields_set & {"name", "maps_url"}:
            raise ValueError("send name, maps_url or both")
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("a building always has a name")
        return self


@router.patch(
    "/buildings/{building_id}",
    responses={404: {"model": ErrorBody}, 409: {"model": ErrorBody}},
    summary="Rename a building or set its map link (university admin, audited)",
)
async def update_building(
    building_id: uuid.UUID,
    body: BuildingUpdate,
    user: MapEditor,
    db: TenantSession,
    request: Request,
) -> BuildingOut:
    building = await _locked_building(db, building_id)
    client = ClientInfo.of(request)
    if body.name is not None and body.name != building.name:
        previous_name = building.name
        building.name = body.name
        try:
            async with db.begin_nested():
                await db.flush()
        except IntegrityError as exc:
            raise ApiError(409, "conflict", "A building with this name exists") from exc
        audit(
            db,
            USERS,
            "building_renamed",
            client,
            actor_id=user.account_id,
            actor_kind="user",
            building_id=str(building.id),
            name=building.name,
            previous_name=previous_name,
        )
    if "maps_url" in body.model_fields_set and body.maps_url != building.maps_url:
        previous_url = building.maps_url
        building.maps_url = body.maps_url
        await db.flush()
        audit(
            db,
            USERS,
            "building_map_link_changed",
            client,
            actor_id=user.account_id,
            actor_kind="user",
            building_id=str(building.id),
            maps_url=building.maps_url,
            previous_maps_url=previous_url,
        )
    return BuildingOut(id=building.id, name=building.name, maps_url=building.maps_url)


@router.delete(
    "/buildings/{building_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorBody}, 409: {"model": ErrorBody}},
    summary="Remove an empty building (university admin, audited)",
)
async def delete_building(
    building_id: uuid.UUID, user: MapEditor, db: TenantSession, request: Request
) -> None:
    """Only a building with no rooms: one with rooms holds real schedule and grade history."""
    building = await _locked_building(db, building_id)
    if await db.scalar(select(Room.id).where(Room.building_id == building.id).limit(1)):
        raise ApiError(409, "building_has_rooms", "The building has rooms and cannot be removed")
    audit(
        db,
        USERS,
        "building_deleted",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        building_id=str(building.id),
        name=building.name,
    )
    await db.delete(building)
    await db.flush()


@router.get("/rooms", summary="Rooms, optionally of one building")
async def list_rooms(
    user: DirectoryReader,
    db: TenantSession,
    building_id: uuid.UUID | None = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[RoomOut]:
    query = select(Room.id, Room.building_id, Room.name, Room.capacity)
    if building_id is not None:
        query = query.where(Room.building_id == building_id)
    rows = await db.execute(query.order_by(Room.building_id, Room.name).limit(limit).offset(offset))
    return [
        RoomOut(id=r.id, building_id=r.building_id, name=r.name, capacity=r.capacity) for r in rows
    ]


class RoomIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    building_id: uuid.UUID
    name: Annotated[str, Field(min_length=1, max_length=CODE_MAX)]
    capacity: Annotated[int, Field(ge=1, le=2000)] | None = None


@router.post(
    "/rooms",
    status_code=status.HTTP_201_CREATED,
    responses={404: {"model": ErrorBody}, 409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Add a room to a building (university admin, audited)",
)
async def create_room(
    body: RoomIn, user: MapEditor, db: TenantSession, request: Request
) -> RoomOut:
    """For the map editor: a room number typed while drawing, not yet in the directory."""
    if not await db.scalar(select(Building.id).where(Building.id == body.building_id)):
        raise NOT_FOUND
    room = Room(building_id=body.building_id, name=body.name, capacity=body.capacity)
    try:
        async with db.begin_nested():
            db.add(room)
            await db.flush()
    except IntegrityError as exc:
        raise ApiError(409, "conflict", "A room with this name exists in the building") from exc
    audit(
        db,
        USERS,
        "room_created",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        room_id=str(room.id),
        building_id=str(room.building_id),
        name=room.name,
    )
    return RoomOut(id=room.id, building_id=room.building_id, name=room.name, capacity=room.capacity)


@router.delete(
    "/rooms/{room_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorBody}, 409: {"model": ErrorBody}},
    summary="Remove a room (university admin, audited)",
)
async def delete_room(
    room_id: uuid.UUID, user: MapEditor, db: TenantSession, request: Request
) -> None:
    """Its lessons keep their grades and schedule entry, just lose the room. A room with
    any booking (even a cancelled one, kept for the audit trail) cannot be made to lose
    it, so that refuses outright instead of the database silently dropping the row."""
    room = (
        await db.execute(select(Room).where(Room.id == room_id).with_for_update())
    ).scalar_one_or_none()
    if room is None:
        raise NOT_FOUND
    if await db.scalar(select(RoomBooking.id).where(RoomBooking.room_id == room.id).limit(1)):
        raise ApiError(409, "room_has_bookings", "The room has bookings and cannot be removed")

    # Hold the building steady while shapes that point at this room are unlinked below,
    # the same lock a floor-plan save takes (app/api/floor_plans.py).
    await db.execute(
        select(Building.id).where(Building.id == room.building_id).with_for_update(key_share=True)
    )
    plans = await db.execute(select(FloorPlan).where(FloorPlan.building_id == room.building_id))
    now = datetime.now(UTC)
    for plan in plans.scalars():
        shapes = [
            {**shape, "room_id": None} if shape.get("room_id") == str(room.id) else shape
            for shape in plan.shapes
        ]
        if shapes != plan.shapes:
            plan.shapes = shapes
            plan.revision += 1
            plan.updated_at = now
            plan.updated_by = user.account_id

    lessons = await db.execute(update(Lesson).where(Lesson.room_id == room.id).values(room_id=None))
    audit(
        db,
        USERS,
        "room_deleted",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        room_id=str(room.id),
        building_id=str(room.building_id),
        name=room.name,
        lessons_unlinked=int(getattr(lessons, "rowcount", 0) or 0),
    )
    await db.delete(room)
    await db.flush()


class RoomSlotOut(BaseModel):
    room_id: uuid.UUID
    lesson_type: Literal["lecture", "practice", "lab"]
    weekday: int
    starts_at: str
    ends_at: str
    week_parity: str


@router.get("/rooms/occupancy", summary="When rooms are taken by the timetable of a term")
async def list_room_occupancy(
    user: DirectoryReader,
    db: TenantSession,
    term_id: uuid.UUID,
    building_id: uuid.UUID | None = None,
) -> list[RoomSlotOut]:
    """Every class of the university as "this room is taken then", for every role.

    `/lessons` answers with the caller's own timetable, so a room where somebody else has
    a class would look free. This says only when and what type, never whose class it is.
    Groups sharing one lecture give one row. Not paginated: a page cut short would show
    taken rooms as free.
    """
    columns = (
        Lesson.room_id,
        Lesson.lesson_type,
        Lesson.weekday,
        Lesson.starts_at,
        Lesson.ends_at,
        Lesson.week_parity,
    )
    query = select(*columns).where(Lesson.term_id == term_id, Lesson.room_id.is_not(None))
    if building_id is not None:
        query = query.join(Room, Room.id == Lesson.room_id).where(Room.building_id == building_id)
    rows = await db.execute(query.distinct().order_by(*columns))
    return [
        RoomSlotOut(
            room_id=r.room_id,
            lesson_type=r.lesson_type,
            weekday=r.weekday,
            starts_at=_hhmm(r.starts_at),
            ends_at=_hhmm(r.ends_at),
            week_parity=r.week_parity,
        )
        for r in rows
    ]


# --- terms -----------------------------------------------------------------------------


class WeekOut(BaseModel):
    number: int
    parity: Literal["odd", "even"]


class TermOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    starts_on: date
    ends_on: date
    weeks: int  # how many education weeks the term spans
    # The education week of the `date` query parameter in this term. null when no date
    # was asked for, or the date is before the first or after the last day of the term.
    week: WeekOut | None


# The server does not guess "today": a university lives in its own time zone, so the
# client sends its local date.
OnDate = Annotated[
    date | None,
    Query(alias="date", description="Local date (YYYY-MM-DD) to find the education week of"),
]


def _term_out(term: Term, on: date | None) -> TermOut:
    week = None if on is None else education_week(term.starts_on, term.ends_on, on)
    return TermOut(
        id=term.id,
        code=term.code,
        name=term.name,
        starts_on=term.starts_on,
        ends_on=term.ends_on,
        weeks=week_count(term.starts_on, term.ends_on),
        week=None if week is None else WeekOut(number=week.number, parity=week.parity),
    )


@router.get("/terms", summary="Academic terms, with the education week of a date")
async def list_terms(
    user: DirectoryReader,
    db: TenantSession,
    on: OnDate = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[TermOut]:
    rows = await db.execute(
        select(Term).order_by(Term.starts_on, Term.code).limit(limit).offset(offset)
    )
    return [_term_out(term, on) for term in rows.scalars()]


@router.get("/terms/{term_id}", summary="One term, with the education week of a date")
async def get_term(
    term_id: uuid.UUID, user: DirectoryReader, db: TenantSession, on: OnDate = None
) -> TermOut:
    # RLS limits this to the caller's university: a foreign id is simply unknown.
    term = (await db.execute(select(Term).where(Term.id == term_id))).scalar_one_or_none()
    if term is None:
        raise NOT_FOUND
    return _term_out(term, on)


# --- groups ----------------------------------------------------------------------------


class PersonRef(BaseModel):
    id: uuid.UUID
    full_name: str | None


class GroupOut(BaseModel):
    id: uuid.UUID
    code: str
    department_id: uuid.UUID
    curator: PersonRef | None
    admission_year: int | None  # NULL in the database: not known
    course: int | None  # `course_on` today; null when not known, not started or graduated


class MemberOut(BaseModel):
    id: uuid.UUID
    full_name: str | None
    login: str | None = None


def _groups_query() -> Select[*tuple[Any, ...]]:
    return select(
        StudyGroup.id,
        StudyGroup.code,
        StudyGroup.department_id,
        StudyGroup.admission_year,
        User.id.label("curator_id"),
        User.full_name.label("curator_name"),
    ).outerjoin(User, User.id == StudyGroup.curator_id)


def _group_out(row: Row[Any]) -> GroupOut:
    """From a `_groups_query` row."""
    return GroupOut(
        id=row.id,
        code=row.code,
        department_id=row.department_id,
        curator=(
            None
            if row.curator_id is None
            else PersonRef(id=row.curator_id, full_name=row.curator_name)
        ),
        admission_year=row.admission_year,
        course=course_on(row.admission_year, datetime.now(UTC).date()),
    )


@router.get("/groups", summary="Study groups I may see")
async def list_groups(
    user: GroupsReader,
    db: TenantSession,
    department_id: uuid.UUID | None = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[GroupOut]:
    query = _groups_query().where(visible_groups(user))
    if department_id is not None:
        query = query.where(StudyGroup.department_id == department_id)
    rows = await db.execute(query.order_by(StudyGroup.code).limit(limit).offset(offset))
    return [_group_out(r) for r in rows]


@router.get("/groups/{group_id}", summary="One study group")
async def get_group(group_id: uuid.UUID, user: GroupsReader, db: TenantSession) -> GroupOut:
    row = (
        await db.execute(_groups_query().where(StudyGroup.id == group_id, visible_groups(user)))
    ).first()
    if row is None:
        raise NOT_FOUND
    return _group_out(row)


@router.get(
    "/groups/{group_id}/members",
    summary="Roster of a group; logins only for those who may see them",
)
async def list_members(
    group_id: uuid.UUID,
    user: GroupsReader,
    db: TenantSession,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[MemberOut]:
    row = (
        await db.execute(
            select(StudyGroup.id, sees_roster_logins(user).label("logins")).where(
                StudyGroup.id == group_id, visible_groups(user)
            )
        )
    ).first()
    if row is None:
        raise NOT_FOUND
    with_logins = bool(row.logins)
    # Without the right to see logins they must not influence the order either.
    tie_break = User.login if with_logins else User.id
    rows = await db.execute(
        select(User.id, User.full_name, User.login)
        .join(GroupMember, GroupMember.student_id == User.id)
        .where(GroupMember.group_id == group_id)
        .order_by(User.full_name, tie_break)
        .limit(limit)
        .offset(offset)
    )
    return [
        MemberOut(id=r.id, full_name=r.full_name, login=r.login if with_logins else None)
        for r in rows
    ]


class CuratorChange(BaseModel):
    curator_id: uuid.UUID | None


@router.put(
    "/groups/{group_id}/curator",
    responses={422: {"model": ErrorBody}},
    summary="Appoint or remove the curator of a group",
)
async def set_curator(
    group_id: uuid.UUID,
    body: CuratorChange,
    user: CuratorAssigner,
    db: TenantSession,
    request: Request,
) -> GroupOut:
    group = (
        await db.execute(
            select(StudyGroup)
            .where(StudyGroup.id == group_id, curator_assignable_groups(user))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if group is None:
        raise NOT_FOUND
    if body.curator_id is not None:
        # RLS limits this to the caller's university: a foreign id is simply unknown.
        curator = (
            await db.execute(select(User).where(User.id == body.curator_id))
        ).scalar_one_or_none()
        if curator is None:
            raise ApiError(422, "unknown_curator", "No such user in this university")
        if curator.role != "curator" or not curator.is_active:
            raise ApiError(422, "not_a_curator", "The user is not an active curator")
    previous = group.curator_id
    if previous != body.curator_id:
        group.curator_id = body.curator_id
        audit(
            db,
            USERS,
            "curator_assigned",
            ClientInfo.of(request),
            subject_id=body.curator_id if body.curator_id is not None else previous,
            actor_id=user.account_id,
            actor_kind="user",
            group_id=str(group.id),
            previous=None if previous is None else str(previous),
        )
        await db.flush()
    row = (await db.execute(_groups_query().where(StudyGroup.id == group.id))).one()
    return _group_out(row)


# --- subjects --------------------------------------------------------------------------


class SubjectOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    department_id: uuid.UUID


def _subject_out(subject: Subject) -> SubjectOut:
    return SubjectOut(
        id=subject.id, code=subject.code, name=subject.name, department_id=subject.department_id
    )


@router.get("/subjects", summary="Subjects I may see")
async def list_subjects(
    user: SubjectsReader,
    db: TenantSession,
    department_id: uuid.UUID | None = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[SubjectOut]:
    query = select(Subject).where(visible_subjects(user))
    if department_id is not None:
        query = query.where(Subject.department_id == department_id)
    rows = await db.execute(query.order_by(Subject.code).limit(limit).offset(offset))
    return [_subject_out(s) for s in rows.scalars()]


@router.get("/subjects/{subject_id}", summary="One subject")
async def get_subject(subject_id: uuid.UUID, user: SubjectsReader, db: TenantSession) -> SubjectOut:
    subject = (
        await db.execute(select(Subject).where(Subject.id == subject_id, visible_subjects(user)))
    ).scalar_one_or_none()
    if subject is None:
        raise NOT_FOUND
    return _subject_out(subject)


# --- lessons ---------------------------------------------------------------------------


class GroupRef(BaseModel):
    id: uuid.UUID
    code: str


class SubjectRef(BaseModel):
    id: uuid.UUID
    code: str
    name: str


class RoomRef(BaseModel):
    id: uuid.UUID
    name: str
    building_id: uuid.UUID
    building_name: str


class TermRef(BaseModel):
    id: uuid.UUID
    code: str


LessonType = Literal["lecture", "practice", "lab"]


class LessonOut(BaseModel):
    id: uuid.UUID
    term: TermRef
    lesson_type: LessonType
    group: GroupRef
    subject: SubjectRef
    teacher: PersonRef
    room: RoomRef | None
    weekday: int
    starts_at: str
    ends_at: str
    week_parity: str


def _lessons_query() -> Select[*tuple[Any, ...]]:
    """Lesson with everything the timetable shows, in one query (no N+1)."""
    return (
        select(Lesson, StudyGroup, Subject, User, Room, Building, Term)
        .join(Term, Term.id == Lesson.term_id)
        .join(StudyGroup, StudyGroup.id == Lesson.group_id)
        .join(Subject, Subject.id == Lesson.subject_id)
        .join(User, User.id == Lesson.teacher_id)
        .outerjoin(Room, Room.id == Lesson.room_id)
        .outerjoin(Building, Building.id == Room.building_id)
    )


def _lesson_out(row: Row[Any]) -> LessonOut:
    """From a `_lessons_query` row."""
    lesson, group, subject, teacher, room, building, term = tuple(row)
    return LessonOut(
        id=lesson.id,
        term=TermRef(id=term.id, code=term.code),
        lesson_type=lesson.lesson_type,
        group=GroupRef(id=group.id, code=group.code),
        subject=SubjectRef(id=subject.id, code=subject.code, name=subject.name),
        teacher=PersonRef(id=teacher.id, full_name=teacher.full_name),
        room=(
            None
            if room is None or building is None
            else RoomRef(
                id=room.id, name=room.name, building_id=building.id, building_name=building.name
            )
        ),
        weekday=lesson.weekday,
        starts_at=_hhmm(lesson.starts_at),
        ends_at=_hhmm(lesson.ends_at),
        week_parity=lesson.week_parity,
    )


@router.get("/lessons", summary="Timetable lessons I may see")
async def list_lessons(
    user: LessonsReader,
    db: TenantSession,
    term_id: uuid.UUID | None = None,
    lesson_type: LessonType | None = None,
    group_id: uuid.UUID | None = None,
    teacher_id: uuid.UUID | None = None,
    subject_id: uuid.UUID | None = None,
    weekday: Annotated[int | None, Query(ge=1, le=7)] = None,
    limit: Limit = 200,
    offset: Offset = 0,
) -> list[LessonOut]:
    query = _lessons_query().where(visible_lessons(user))
    if term_id is not None:
        query = query.where(Lesson.term_id == term_id)
    if lesson_type is not None:
        query = query.where(Lesson.lesson_type == lesson_type)
    if group_id is not None:
        query = query.where(Lesson.group_id == group_id)
    if teacher_id is not None:
        query = query.where(Lesson.teacher_id == teacher_id)
    if subject_id is not None:
        query = query.where(Lesson.subject_id == subject_id)
    if weekday is not None:
        query = query.where(Lesson.weekday == weekday)
    rows = await db.execute(
        query.order_by(
            Term.starts_on,
            Term.code,
            Lesson.weekday,
            Lesson.starts_at,
            StudyGroup.code,
            Subject.code,
            Lesson.id,
        )
        .limit(limit)
        .offset(offset)
    )
    return [_lesson_out(r) for r in rows]


@router.get("/lessons/{lesson_id}", summary="One lesson")
async def get_lesson(lesson_id: uuid.UUID, user: LessonsReader, db: TenantSession) -> LessonOut:
    row = (
        await db.execute(_lessons_query().where(Lesson.id == lesson_id, visible_lessons(user)))
    ).first()
    if row is None:
        raise NOT_FOUND
    return _lesson_out(row)


async def _locked_lesson(db: AsyncSession, user: Principal, lesson_id: uuid.UUID) -> Lesson:
    lesson = (
        await db.execute(
            select(Lesson).where(Lesson.id == lesson_id, visible_lessons(user)).with_for_update()
        )
    ).scalar_one_or_none()
    if lesson is None:
        raise NOT_FOUND
    return lesson


@router.delete(
    "/lessons/{lesson_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={409: {"model": ErrorBody}},
    summary="Delete a lesson (university admin only, audited)",
)
async def delete_lesson(
    lesson_id: uuid.UUID, user: LessonDeleter, db: TenantSession, request: Request
) -> None:
    lesson = await _locked_lesson(db, user, lesson_id)
    if await db.scalar(select(Grade.id).where(Grade.lesson_id == lesson.id).limit(1)):
        # Grades are records; a lesson that has them stays in the timetable history.
        raise ApiError(409, "lesson_has_grades", "The lesson has grades and cannot be deleted")
    audit(
        db,
        USERS,
        "lesson_deleted",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        lesson_id=str(lesson.id),
        term_id=str(lesson.term_id),
        lesson_type=lesson.lesson_type,
        group_id=str(lesson.group_id),
        # Not `subject_id`: that name is the audit event's own account column.
        lesson_subject_id=str(lesson.subject_id),
        teacher_id=str(lesson.teacher_id),
        weekday=lesson.weekday,
        starts_at=_hhmm(lesson.starts_at),
        week_parity=lesson.week_parity,
    )
    await db.delete(lesson)
    await db.flush()
