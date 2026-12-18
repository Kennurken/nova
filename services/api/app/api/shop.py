"""Cosmetics shop (DF7): a student spends points earned by grades on looks.

- `GET /shop`: my balance, the catalog with what I own, and what I wear.
- `POST /shop/purchases` `{item_id}`: buy an item; 201 with the same state as `GET /shop`.
- `PUT /shop/equipped` `{kind, item_id | null}`: wear a bought item, or take one off.

Students and group leaders only, and only their own shop: no endpoint takes a student
id, so another person's balance and purchases are never sent. What a student wears is
shown in their profile (`cosmetics`), to those who see the profile.

Points are counted from the student's current class grades (`app/shop/rules.py`) plus
`HELP_POINTS` for each confirmed mark of peer help the student gave (DF12,
`app/help/rules.py`); the shop reads grades and never writes them, so the journal, the
averages and the rating do not move. A purchase holds a per-student lock while it
recounts the balance, so two parallel purchases cannot both spend the same points; the
database refuses a second purchase of one item and wearing an item that was not bought.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal, TenantSession
from app.auth.permissions import Permission, permit
from app.errors import ApiError, ErrorBody
from app.grades.models import CLASS, Grade
from app.grades.scope import visible_grades
from app.help import rules as help_rules
from app.help.models import PeerHelp
from app.shop import rules
from app.shop.models import ShopEquipped, ShopPurchase

router = APIRouter(
    prefix="/shop",
    tags=["shop"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}},
)

ITEM_UNKNOWN = ApiError(422, "item_unknown", "There is no such item in the shop")

Student = Annotated[Principal, Depends(permit(Permission.SHOP_USE))]


class ItemOut(BaseModel):
    id: str
    kind: rules.Kind
    price: int
    owned: bool


class CosmeticsOut(BaseModel):
    """Item ids a student wears, one per kind; null when nothing is worn."""

    theme: str | None = None
    frame: str | None = None
    portfolio: str | None = None


class ShopOut(BaseModel):
    balance: int  # earned - spent; below zero after a grade was corrected downwards
    earned: int  # grades and help together
    help_points: int  # the part of `earned` that came from confirmed peer help (DF12)
    spent: int
    items: list[ItemOut]
    equipped: CosmeticsOut


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PurchaseIn(_Strict):
    item_id: str = Field(max_length=rules.ITEM_ID_MAX)


class EquipIn(_Strict):
    kind: rules.Kind
    item_id: str | None = Field(max_length=rules.ITEM_ID_MAX)


async def _earned(db: AsyncSession, user: Principal) -> int:
    """Points for my class grades: the rows of my journal (`visible_grades`), my own."""
    rows = await db.execute(
        select(Grade.points, func.count())
        .where(visible_grades(user), Grade.student_id == user.account_id, Grade.kind == CLASS)
        .group_by(Grade.points)
    )
    return rules.earned((points, count) for points, count in rows)


async def _help_points(db: AsyncSession, user: Principal) -> int:
    """Points for confirmed marks of help I gave; revoked and pending ones give nothing."""
    confirmed = await db.scalar(
        select(func.count(PeerHelp.id)).where(
            PeerHelp.university_id == user.university_id,
            PeerHelp.helper_id == user.account_id,
            PeerHelp.status == "confirmed",
        )
    )
    return help_rules.HELP_POINTS * int(confirmed or 0)


async def _balance(db: AsyncSession, user: Principal) -> rules.Balance:
    spent = await db.scalar(
        select(func.coalesce(func.sum(ShopPurchase.price), 0)).where(
            ShopPurchase.student_id == user.account_id
        )
    )
    from_help = await _help_points(db, user)
    return rules.Balance(
        earned=await _earned(db, user) + from_help, spent=int(spent or 0), from_help=from_help
    )


async def cosmetics_of(db: AsyncSession, student_id: uuid.UUID) -> CosmeticsOut:
    """What a student wears. Items no longer in the catalog are not shown."""
    rows = await db.execute(
        select(ShopEquipped.kind, ShopEquipped.item_id).where(ShopEquipped.student_id == student_id)
    )
    worn = {kind: item_id for kind, item_id in rows if rules.item(item_id)}
    return CosmeticsOut(**worn)


async def _state(db: AsyncSession, user: Principal) -> ShopOut:
    balance = await _balance(db, user)
    owned = set(
        (
            await db.execute(
                select(ShopPurchase.item_id).where(ShopPurchase.student_id == user.account_id)
            )
        ).scalars()
    )
    return ShopOut(
        balance=balance.balance,
        earned=balance.earned,
        help_points=balance.from_help,
        spent=balance.spent,
        items=[
            ItemOut(id=i.id, kind=i.kind, price=i.price, owned=i.id in owned) for i in rules.CATALOG
        ],
        equipped=await cosmetics_of(db, user.account_id),
    )


async def _lock_student(db: AsyncSession, student_id: uuid.UUID) -> None:
    """Serialize one student's purchases: the balance is recounted under the lock, so
    two parallel requests cannot both spend the last points. Released at the end of the
    transaction."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"shop:{student_id}"},
    )


@router.get("", summary="My points, the catalog and what I wear")
async def my_shop(user: Student, db: TenantSession) -> ShopOut:
    return await _state(db, user)


@router.post(
    "/purchases",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Buy an item with my points",
)
async def buy(body: PurchaseIn, user: Student, db: TenantSession) -> ShopOut:
    item = rules.item(body.item_id)
    if item is None:
        raise ITEM_UNKNOWN
    await _lock_student(db, user.account_id)
    owned = await db.scalar(
        select(ShopPurchase.id).where(
            ShopPurchase.student_id == user.account_id, ShopPurchase.item_id == item.id
        )
    )
    if owned is not None:
        raise ApiError(409, "already_owned", "This item is already bought")
    if not (await _balance(db, user)).affords(item.price):
        raise ApiError(409, "not_enough_points", "Not enough points for this item")
    try:
        async with db.begin_nested():
            db.add(
                ShopPurchase(
                    student_id=user.account_id, kind=item.kind, item_id=item.id, price=item.price
                )
            )
            await db.flush()
    except IntegrityError as exc:  # the unique key: bought by a request that won the race
        raise ApiError(409, "already_owned", "This item is already bought") from exc
    return await _state(db, user)


@router.put(
    "/equipped",
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Wear a bought item, or take off the item of a kind (item_id null)",
)
async def equip(body: EquipIn, user: Student, db: TenantSession) -> ShopOut:
    if body.item_id is None:
        await db.execute(
            delete(ShopEquipped).where(
                ShopEquipped.student_id == user.account_id, ShopEquipped.kind == body.kind
            )
        )
        return await _state(db, user)

    item = rules.item(body.item_id)
    if item is None:
        raise ITEM_UNKNOWN
    if item.kind != body.kind:
        raise ApiError(422, "wrong_kind", f"This item is not a {body.kind}")
    owned = await db.scalar(
        select(ShopPurchase.id).where(
            ShopPurchase.student_id == user.account_id, ShopPurchase.item_id == item.id
        )
    )
    if owned is None:
        raise ApiError(409, "not_owned", "Buy this item before wearing it")
    await db.execute(
        insert(ShopEquipped)
        .values(student_id=user.account_id, kind=item.kind, item_id=item.id)
        .on_conflict_do_update(constraint="uq_shop_equipped_kind", set_={"item_id": item.id})
    )
    return await _state(db, user)
