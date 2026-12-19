import { ApiError, type ItemOut, type ShopOut } from "@nova/api-client";
import { useEffect, useState } from "react";
import { shopApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { skinOf, wearTheme } from "../../lib/skin";
import { themeArt } from "../../lib/themeArt";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { PageHeader } from "../../ui/PageHeader";
import { ShopSkeleton } from "../../ui/PageSkeletons";
import { Panel } from "../../ui/Panel";
import { ErrorState } from "../../ui/States";
import { toast } from "../../ui/Toast";
import { frameRing, itemName, KINDS, lookOf } from "./catalog";
import { LookPreview } from "./LookPreview";

const ERROR_CODES = [
  "already_owned",
  "not_enough_points",
  "not_owned",
  "item_unknown",
  "wrong_kind",
] as const;
type ErrorCode = (typeof ERROR_CODES)[number];

function errorCode(error: unknown): ErrorCode | "generic" {
  const code = error instanceof ApiError ? error.code : undefined;
  return ERROR_CODES.find((known) => known === code) ?? "generic";
}

function ItemCard({
  item,
  equipped,
  canAfford,
  busy,
  problem,
  onBuy,
  onEquip,
  onUnequip,
}: {
  item: ItemOut;
  equipped: boolean;
  canAfford: boolean;
  busy: boolean;
  problem: string | null;
  onBuy: () => void;
  onEquip: () => void;
  onUnequip: () => void;
}) {
  const { t } = useLocale();
  const name = itemName(t, item.id);
  const look = item.kind === "portfolio" ? lookOf(item.id) : null;
  return (
    <li
      className={cx(
        "grid gap-10 rounded-md p-12",
        equipped ? "bg-signal-tint inset-ring-2 inset-ring-signal" : "inset-ring inset-ring-line",
      )}
    >
      {item.kind === "theme" ? (
        // The theme's own colours: what the site will look like, before it is bought.
        <span
          aria-hidden="true"
          data-skin={skinOf(item.id) ?? undefined}
          className="flex h-[72px] overflow-hidden rounded-sm"
        >
          <span className="w-[22%] bg-rail" />
          <span
            style={themeArt(item.id) ?? undefined}
            className="flex flex-1 items-end bg-grad-hero p-8"
          >
            <span className="h-8 w-32 rounded-full bg-signal inset-ring inset-ring-on-grad" />
          </span>
        </span>
      ) : null}
      {look ? <LookPreview look={look} /> : null}
      <div className="flex items-start gap-10">
        {item.kind === "frame" ? (
          <Avatar name={name} photo={null} ring={frameRing(item.id)} className="w-[36px]" />
        ) : null}
        <div className="grid min-w-0 flex-1 gap-2">
          <p className="font-semibold">{name}</p>
          {look ? <p className="text-small text-pretty">{t(`shop.look.${look}`)}</p> : null}
          <p className="text-small text-sub">{t("shop.price", { price: item.price })}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-8">
        {item.owned ? (
          <>
            <span className="text-small text-sub">{t("shop.status.owned")}</span>
            {equipped ? (
              <Button
                variant="secondary"
                loading={busy}
                aria-label={t("shop.action.unequipItem", { name })}
                onClick={onUnequip}
              >
                {t("shop.action.unequip")}
              </Button>
            ) : (
              <Button
                variant="secondary"
                loading={busy}
                aria-label={t("shop.action.equipItem", { name })}
                onClick={onEquip}
              >
                {t("shop.action.equip")}
              </Button>
            )}
          </>
        ) : (
          <>
            <span className="text-small text-sub">
              {t(canAfford ? "shop.status.canBuy" : "shop.status.cannotAfford")}
            </span>
            <Button
              loading={busy}
              disabled={!canAfford}
              aria-label={t("shop.action.buyItem", { name })}
              onClick={onBuy}
            >
              {t("shop.action.buy")}
            </Button>
          </>
        )}
      </div>
      {problem ? (
        <p role="alert" className="text-small text-pretty text-busy">
          {problem}
        </p>
      ) : null}
    </li>
  );
}

/**
 * `/shop` (DF7): a student spends points earned by grades on a theme, a profile frame
 * and a portfolio look. Pure decoration — a purchase never touches a grade, an average
 * or a place in the rating. Group leaders have the same `shop:use` right as students.
 */
export function Shop() {
  const { t } = useLocale();
  const [shop, setShop] = useState<ShopOut | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    shopApi.my().then(
      (out) => {
        if (!cancelled) setShop(out);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  async function run(
    item: ItemOut,
    call: () => Promise<ShopOut>,
    toastKey: "bought" | "equipped" | "unequipped",
  ) {
    setBusyId(item.id);
    setProblem(null);
    try {
      const next = await call();
      setShop(next);
      if (item.kind === "theme") wearTheme(next.equipped.theme);
      toast(t(`shop.${toastKey}`, { name: itemName(t, item.id) }));
    } catch (error) {
      setProblem({ id: item.id, text: t(`shop.error.${errorCode(error)}`) });
    } finally {
      setBusyId(null);
    }
  }

  let body;
  if (failed) {
    body = (
      <Panel>
        <ErrorState
          title={t("shop.loadError")}
          onRetry={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      </Panel>
    );
  } else if (!shop) {
    body = <ShopSkeleton />;
  } else {
    const byKind = KINDS.map((kind) => ({
      kind,
      items: shop.items.filter((item) => item.kind === kind),
    }));
    body = (
      <div className="grid max-w-content gap-24">
        <Panel>
          <dl className="flex flex-wrap gap-x-48 gap-y-12 p-16">
            <div>
              <dt className="text-small text-sub">{t("shop.balance.earned")}</dt>
              <dd className="text-page-title font-bold tabular-nums">{shop.earned}</dd>
            </div>
            <div>
              <dt className="text-small text-sub">{t("shop.balance.spent")}</dt>
              <dd className="text-page-title font-bold tabular-nums">{shop.spent}</dd>
            </div>
            <div>
              <dt className="text-small text-sub">{t("shop.balance.balance")}</dt>
              <dd className="text-page-title font-bold tabular-nums">{shop.balance}</dd>
            </div>
          </dl>
          {shop.balance < 0 ? (
            <p className="px-16 pb-16 text-small text-pretty text-sub">
              {t("shop.balance.negativeNote")}
            </p>
          ) : null}
        </Panel>
        {byKind.map(({ kind, items }) => (
          <Panel key={kind} title={t(`shop.kind.${kind}`)}>
            <p className="max-w-measure px-16 pt-16 text-small text-pretty text-sub">
              {t(`shop.about.${kind}`)}
            </p>
            <ul className="grid gap-8 p-16 sm:grid-cols-2 lg:grid-cols-4">
              {items.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  equipped={shop.equipped[kind] === item.id}
                  canAfford={shop.balance >= item.price}
                  busy={busyId === item.id}
                  problem={problem?.id === item.id ? problem.text : null}
                  onBuy={() => void run(item, () => shopApi.buy(item.id), "bought")}
                  onEquip={() =>
                    void run(item, () => shopApi.equip(item.kind, item.id), "equipped")
                  }
                  onUnequip={() =>
                    void run(item, () => shopApi.equip(item.kind, null), "unequipped")
                  }
                />
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    );
  }

  return (
    <>
      <PageHeader title={t("shop.title")} lede={t("shop.lede")} />
      {body}
    </>
  );
}
