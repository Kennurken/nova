"""Shop tables (DF7): what a student bought and what they wear.

- `shop_purchases`: one row per item a student owns, with the price paid. The unique key
  (`uq_shop_purchases_item`) refuses a second purchase of the same item even if two
  requests race past the code.
- `shop_equipped`: at most one item per kind per student. The foreign key to the
  purchase means the database itself refuses to equip an item that was not bought, or
  to equip it as another kind.

No points are stored: the balance is counted from grades and prices (`rules.py`).
"""

import uuid
from typing import Final

from sqlalchemy import (
    CheckConstraint,
    ForeignKeyConstraint,
    SmallInteger,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin
from app.shop.rules import ITEM_ID_MAX, KINDS

_KIND_LIST: Final = ", ".join(f"'{k}'" for k in KINDS)


def _student_fk(table: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", "student_id"],
        ["users.university_id", "users.id"],
        name=f"fk_{table}_student_id_same_university",
        ondelete="CASCADE",
    )


class ShopPurchase(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "shop_purchases"
    __table_args__ = (
        UniqueConstraint("university_id", "student_id", "item_id", name="uq_shop_purchases_item"),
        # Target of the equipped item's foreign key: the kind travels with the item.
        UniqueConstraint(
            "university_id", "student_id", "kind", "item_id", name="uq_shop_purchases_kind_item"
        ),
        _student_fk("shop_purchases"),
        CheckConstraint(f"kind IN ({_KIND_LIST})", name="kind"),
        CheckConstraint("price > 0", name="price"),
    )

    student_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(16))
    item_id: Mapped[str] = mapped_column(String(ITEM_ID_MAX))
    price: Mapped[int] = mapped_column(SmallInteger)  # what was paid, whatever it costs now


class ShopEquipped(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "shop_equipped"
    __table_args__ = (
        UniqueConstraint("university_id", "student_id", "kind", name="uq_shop_equipped_kind"),
        _student_fk("shop_equipped"),
        ForeignKeyConstraint(
            ["university_id", "student_id", "kind", "item_id"],
            [
                "shop_purchases.university_id",
                "shop_purchases.student_id",
                "shop_purchases.kind",
                "shop_purchases.item_id",
            ],
            name="fk_shop_equipped_purchase",
            ondelete="CASCADE",
        ),
        CheckConstraint(f"kind IN ({_KIND_LIST})", name="kind"),
    )

    student_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(16))
    item_id: Mapped[str] = mapped_column(String(ITEM_ID_MAX))
