"""Room booking (DF2) and free-room suggestions (DF10).

A slot of a room is taken by a lesson of the timetable that meets that day, or by an
active booking. Everyone in the university sees which slots are taken: an occupied room
is not personal data. Who booked it and why is shown to staff only, never to students.

Teachers, curators and the university admin book. A booking is cancelled by its author
or the admin; another person's booking answers 404, as if it did not exist.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, Select, and_, func, or_, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import STUDENTS, Permission, permit
from app.auth.realm import USERS, ClientInfo, audit
from app.bookings import rules
from app.bookings.models import PURPOSE_MAX, PairSlot, RoomBooking
from app.db.models import Building
from app.errors import ApiError, ErrorBody
from app.structure.models import Lesson, Room, Term

router = APIRouter(
    prefix="/bookings",
    tags=["bookings"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

NOT_FOUND = ApiError(404, "not_found", "Not found")
SLOT_UNKNOWN = ApiError(422, "slot_unknown", "There is no such pair in the grid")

Reader = Annotated[Principal, Depends(permit(Permission.BOOKINGS_READ))]
Booker = Annotated[Principal, Depends(permit(Permission.ROOMS_BOOK))]

CellState = Literal["free", "lesson", "booking"]


def _hhmm(value: time) -> str:
    return value.strftime("%H:%M")


def _now() -> datetime:
    return datetime.now(UTC)


def _short_name(full_name: str | None, login: str) -> str:
    """Surname and first initial ("Seitkali A."); the login if there is no name."""
    parts = (full_name or "").split()
    if not parts:
        return login
    return f"{parts[0]} {parts[1][0]}." if len(parts) > 1 else parts[0]


def _upcoming() -> ColumnElement[bool]:
    """Condition on `RoomBooking` joined with its `PairSlot`: the pair has not ended yet.
    Today's pairs that are over no longer count toward the limit and leave `/mine`."""
    local = rules.local_now(_now())
    today, now = local.date(), local.time().replace(tzinfo=None)
    return or_(RoomBooking.day > today, and_(RoomBooking.day == today, PairSlot.ends_at > now))


def _with_slot(query: Select) -> Select:  # type: ignore[type-arg]
    return query.join(
        PairSlot,
        and_(
            PairSlot.university_id == RoomBooking.university_id,
            PairSlot.number == RoomBooking.slot,
        ),
    )


# --- the grid ----------------------------------------------------------------------------


class SlotOut(BaseModel):
    number: int
    starts_at: str
    ends_at: str


async def _slots(db: AsyncSession) -> list[PairSlot]:
    return list((await db.execute(select(PairSlot).order_by(PairSlot.number))).scalars())


def _slot_out(slot: PairSlot) -> SlotOut:
    return SlotOut(number=slot.number, starts_at=_hhmm(slot.starts_at), ends_at=_hhmm(slot.ends_at))


@router.get("/slots", summary="The university's pair grid")
async def list_slots(user: Reader, db: TenantSession) -> list[SlotOut]:
    return [_slot_out(s) for s in await _slots(db)]


# --- occupancy of one day ----------------------------------------------------------------


class BookingRef(BaseModel):
    id: uuid.UUID
    mine: bool
    by: str | None = Field(description="Who booked; null for students")
    purpose: str | None = Field(description="Why; null for students")


class CellOut(BaseModel):
    slot: int
    state: CellState
    booking: BookingRef | None = None


class RoomDayOut(BaseModel):
    room_id: uuid.UUID
    building_id: uuid.UUID
    name: str
    capacity: int | None
    cells: list[CellOut]


class DayOut(BaseModel):
    date: date
    slots: list[SlotOut]
    rooms: list[RoomDayOut]


@dataclass(frozen=True)
class _ActiveBooking:
    id: uuid.UUID
    room_id: uuid.UUID
    slot: int
    booked_by: uuid.UUID
    by: str
    purpose: str


async def _lessons_by_room(
    db: AsyncSession, day: date
) -> dict[uuid.UUID, list[rules.WeeklyLesson]]:
    """Lessons with a room that could meet on `day`: its weekday, a term around it."""
    rows = await db.execute(
        select(
            Lesson.room_id,
            Lesson.weekday,
            Lesson.starts_at,
            Lesson.ends_at,
            Lesson.week_parity,
            Term.starts_on,
            Term.ends_on,
        )
        .join(Term, Term.id == Lesson.term_id)
        .where(
            Lesson.room_id.is_not(None),
            Lesson.weekday == day.isoweekday(),
            Term.starts_on <= day,
            Term.ends_on >= day,
        )
    )
    found: dict[uuid.UUID, list[rules.WeeklyLesson]] = {}
    for r in rows:
        found.setdefault(r.room_id, []).append(
            rules.WeeklyLesson(
                r.weekday, r.starts_at, r.ends_at, r.week_parity, r.starts_on, r.ends_on
            )
        )
    return found


async def _bookings_of_day(
    db: AsyncSession, day: date, room_id: uuid.UUID | None = None
) -> list[_ActiveBooking]:
    query = (
        select(
            RoomBooking.id,
            RoomBooking.room_id,
            RoomBooking.slot,
            RoomBooking.booked_by,
            RoomBooking.purpose,
            User.full_name,
            User.login,
        )
        .join(User, User.id == RoomBooking.booked_by)
        .where(RoomBooking.day == day, RoomBooking.cancelled_at.is_(None))
    )
    if room_id is not None:
        query = query.where(RoomBooking.room_id == room_id)
    return [
        _ActiveBooking(
            r.id, r.room_id, r.slot, r.booked_by, _short_name(r.full_name, r.login), r.purpose
        )
        for r in await db.execute(query)
    ]


def _cell_state(
    slot: PairSlot,
    day: date,
    lessons: list[rules.WeeklyLesson],
    booking: _ActiveBooking | None,
) -> CellState:
    if booking is not None:
        return "booking"
    if any(
        rules.lesson_holds_slot(lesson, day, slot.starts_at, slot.ends_at) for lesson in lessons
    ):
        return "lesson"
    return "free"


def _ref(user: Principal, booking: _ActiveBooking) -> BookingRef:
    staff = user.role not in STUDENTS
    return BookingRef(
        id=booking.id,
        mine=booking.booked_by == user.account_id,
        by=booking.by if staff else None,
        purpose=booking.purpose if staff else None,
    )


def _rooms_query(
    building_id: uuid.UUID | None,
) -> Select[uuid.UUID, uuid.UUID, str, int | None, str]:
    query = (
        select(
            Room.id,
            Room.building_id,
            Room.name,
            Room.capacity,
            Building.name.label("building_name"),
        )
        .join(Building, Building.id == Room.building_id)
        .order_by(Building.name, Room.name)
    )
    if building_id is not None:
        query = query.where(Room.building_id == building_id)
    return query


@router.get("/day", summary="Which slots of every room are taken on a date")
async def day_occupancy(
    user: Reader,
    db: TenantSession,
    day: Annotated[date, Query(alias="date")],
    building_id: uuid.UUID | None = None,
) -> DayOut:
    slots = await _slots(db)
    lessons = await _lessons_by_room(db, day)
    bookings = {(b.room_id, b.slot): b for b in await _bookings_of_day(db, day)}
    rooms: list[RoomDayOut] = []
    for room in await db.execute(_rooms_query(building_id)):
        cells = []
        for slot in slots:
            booking = bookings.get((room.id, slot.number))
            cells.append(
                CellOut(
                    slot=slot.number,
                    state=_cell_state(slot, day, lessons.get(room.id, []), booking),
                    booking=_ref(user, booking) if booking else None,
                )
            )
        rooms.append(
            RoomDayOut(
                room_id=room.id,
                building_id=room.building_id,
                name=room.name,
                capacity=room.capacity,
                cells=cells,
            )
        )
    return DayOut(date=day, slots=[_slot_out(s) for s in slots], rooms=rooms)


# --- DF10: free rooms for a number of people ---------------------------------------------


class FreeRoomOut(BaseModel):
    room_id: uuid.UUID
    building_id: uuid.UUID
    name: str
    capacity: int


async def _slot(db: AsyncSession, number: int) -> PairSlot:
    found = (
        await db.execute(select(PairSlot).where(PairSlot.number == number))
    ).scalar_one_or_none()
    if found is None:
        raise SLOT_UNKNOWN
    return found


@router.get("/free", summary="Free rooms that fit a number of people, tightest first (DF10)")
async def free_rooms(
    user: Reader,
    db: TenantSession,
    day: Annotated[date, Query(alias="date")],
    slot: Annotated[int, Query(ge=1, le=12)],
    seats: Annotated[int, Query(ge=1, le=2000)],
    building_id: uuid.UUID | None = None,
) -> list[FreeRoomOut]:
    pair = await _slot(db, slot)
    lessons = await _lessons_by_room(db, day)
    taken = {b.room_id for b in await _bookings_of_day(db, day) if b.slot == slot}
    candidates = [
        rules.RoomSeats(r.id, r.building_id, r.building_name, r.name, r.capacity)
        for r in await db.execute(_rooms_query(building_id))
        if r.id not in taken and _cell_state(pair, day, lessons.get(r.id, []), None) == "free"
    ]
    return [
        FreeRoomOut(
            room_id=c.room_id, building_id=c.building_id, name=c.name, capacity=c.capacity or 0
        )
        for c in rules.suggest(candidates, seats)
    ]


# --- booking and cancelling --------------------------------------------------------------


class BookingIn(BaseModel):
    room_id: uuid.UUID
    day: date = Field(alias="date")
    slot: int = Field(ge=1, le=12)
    purpose: str = Field(default="", max_length=PURPOSE_MAX)


class BookingOut(BaseModel):
    id: uuid.UUID
    room_id: uuid.UUID
    date: date
    slot: int
    starts_at: str
    ends_at: str
    purpose: str
    by: str
    mine: bool


async def _lock_person(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Serialize one person's bookings, so two parallel requests cannot both pass the
    limit of active bookings. Released at the end of the transaction."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"room_booking:{user_id}"},
    )


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Book a free room for one pair slot",
)
async def book_room(
    body: BookingIn, user: Booker, db: TenantSession, request: Request
) -> BookingOut:
    pair = await _slot(db, body.slot)
    problem = rules.date_problem(body.day, pair.ends_at, _now())
    if problem == "date_past":
        raise ApiError(422, "date_past", "This slot has already passed")
    if problem == "date_too_far":
        raise ApiError(
            422, "date_too_far", f"A room can be booked at most {rules.HORIZON_DAYS} days ahead"
        )
    room = (await db.execute(select(Room.id).where(Room.id == body.room_id))).first()
    if room is None:
        raise NOT_FOUND
    lessons = (await _lessons_by_room(db, body.day)).get(body.room_id, [])
    if _cell_state(pair, body.day, lessons, None) == "lesson":
        raise ApiError(409, "slot_taken", "A lesson is held in this room at that time")

    await _lock_person(db, user.account_id)
    active = await db.scalar(
        _with_slot(select(func.count()).select_from(RoomBooking)).where(
            RoomBooking.booked_by == user.account_id,
            RoomBooking.cancelled_at.is_(None),
            _upcoming(),
        )
    )
    if (active or 0) >= rules.ACTIVE_LIMIT:
        raise ApiError(
            409, "too_many_bookings", f"At most {rules.ACTIVE_LIMIT} upcoming bookings per person"
        )

    purpose = body.purpose.strip()
    booking = RoomBooking(
        room_id=body.room_id,
        booked_by=user.account_id,
        day=body.day,
        slot=body.slot,
        purpose=purpose,
    )
    try:
        async with db.begin_nested():
            db.add(booking)
            await db.flush()
    except IntegrityError as exc:
        # The partial unique index: someone else booked this slot first.
        raise ApiError(409, "slot_taken", "This room is already booked at that time") from exc
    audit(
        db,
        USERS,
        "room_booked",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        booking_id=str(booking.id),
        room_id=str(body.room_id),
        day=body.day.isoformat(),
        slot=body.slot,
    )
    me = (
        await db.execute(select(User.full_name, User.login).where(User.id == user.account_id))
    ).one()
    return BookingOut(
        id=booking.id,
        room_id=body.room_id,
        date=body.day,
        slot=body.slot,
        starts_at=_hhmm(pair.starts_at),
        ends_at=_hhmm(pair.ends_at),
        purpose=purpose,
        by=_short_name(me.full_name, me.login),
        mine=True,
    )


@router.get("/mine", summary="My upcoming bookings")
async def my_bookings(user: Booker, db: TenantSession) -> list[BookingOut]:
    rows = await db.execute(
        _with_slot(
            select(RoomBooking, PairSlot.starts_at, PairSlot.ends_at, User.full_name, User.login)
        )
        .join(User, User.id == RoomBooking.booked_by)
        .where(
            RoomBooking.booked_by == user.account_id,
            RoomBooking.cancelled_at.is_(None),
            _upcoming(),
        )
        .order_by(RoomBooking.day, RoomBooking.slot)
    )
    return [
        BookingOut(
            id=b.id,
            room_id=b.room_id,
            date=b.day,
            slot=b.slot,
            starts_at=_hhmm(starts_at),
            ends_at=_hhmm(ends_at),
            purpose=b.purpose,
            by=_short_name(full_name, login),
            mine=True,
        )
        for b, starts_at, ends_at, full_name, login in rows
    ]


@router.delete(
    "/{booking_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={409: {"model": ErrorBody}},
    summary="Cancel an upcoming booking: one's own, or any as the university admin",
)
async def cancel_booking(
    booking_id: uuid.UUID, user: Booker, db: TenantSession, request: Request
) -> None:
    query = select(RoomBooking).where(
        RoomBooking.id == booking_id, RoomBooking.cancelled_at.is_(None)
    )
    if user.role != "university_admin":
        query = query.where(RoomBooking.booked_by == user.account_id)
    booking = (await db.execute(query.with_for_update())).scalar_one_or_none()
    if booking is None:
        raise NOT_FOUND
    pair = await _slot(db, booking.slot)
    if rules.date_problem(booking.day, pair.ends_at, _now()) == "date_past":
        # The pair took place: cancelling it now would rewrite who used the room.
        raise ApiError(409, "booking_past", "This pair is over and cannot be cancelled")
    booking.cancelled_at = _now()
    booking.cancelled_by = user.account_id
    audit(
        db,
        USERS,
        "room_booking_cancelled",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        booking_id=str(booking.id),
        room_id=str(booking.room_id),
        day=booking.day.isoformat(),
        slot=booking.slot,
        booked_by=str(booking.booked_by),
    )
    await db.flush()
