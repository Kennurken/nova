import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ChainOut } from "@nova/api-client";
import { cx } from "../../../lib/cx";
import { useLocale } from "../../../lib/i18n";
import { animate, prefersReducedMotion } from "../../../lib/motion";
import { useAuth } from "../../../lib/useAuth";
import { Button } from "../../../ui/Button";
import { AlertIcon, CheckIcon } from "../../../ui/icons";
import { Skeleton } from "../../../ui/States";
import { CountUp } from "../CountUp";
import { useHomeEntrance } from "../entrance";
import { HomeBlock } from "../HomeBlock";
import { homeApi, useHomeLoad } from "../useHomeLoad";

/** Rectorate and the university admin: the same `ChainVerifier` dependency as the backend's `/grades/chain`. */
function canSee(role: string | undefined): boolean {
  return role === "rectorate" || role === "university_admin";
}

const SEGMENTS = 12;
/** In the broken picture the chain is cut after this many links. */
const CUT_AFTER = 6;
const SCAN_MS = 900;
const SEGMENT_MS = 180;

const clock = (locale: string) =>
  new Date().toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function ChainBody({ initial }: { initial: ChainOut }) {
  const { t, locale } = useLocale();
  const entrance = useHomeEntrance();
  const [chain, setChain] = useState(initial);
  const [checkedAt, setCheckedAt] = useState(() => clock(locale));
  const [scanning, setScanning] = useState(false);
  const [failed, setFailed] = useState(false);
  const links = useRef<HTMLDivElement>(null);
  const sweep = useRef<HTMLSpanElement>(null);

  // The links light up one after another: on the entrance, and on every re-check.
  const lightUp = useCallback((delay: number, span: number) => {
    if (prefersReducedMotion()) return [];
    const items = [...(links.current?.children ?? [])];
    const step = items.length > 1 ? (span - SEGMENT_MS) / (items.length - 1) : 0;
    return items.map((item, i) =>
      animate(item, [{ opacity: 0.25 }, { opacity: 1 }], {
        duration: SEGMENT_MS,
        delay: delay + i * step,
        fill: "backwards",
      }),
    );
  }, []);

  useLayoutEffect(() => {
    if (!entrance) return;
    const runs = lightUp(260, 620);
    return () => runs.forEach((run) => run?.cancel());
  }, [entrance, lightUp]);

  const check = async () => {
    setScanning(true);
    setFailed(false);
    if (!prefersReducedMotion() && sweep.current) {
      animate(
        sweep.current,
        [
          { translate: "-110% 0", opacity: 1 },
          { translate: "110% 0", opacity: 1 },
        ],
        { duration: SCAN_MS, easing: "inOut" },
      );
      lightUp(0, SCAN_MS);
    }
    const [result] = await Promise.allSettled([
      homeApi.grades.verifyChain(),
      prefersReducedMotion() ? Promise.resolve() : wait(SCAN_MS),
    ]);
    if (result.status === "fulfilled") {
      setChain(result.value);
      setCheckedAt(clock(locale));
    } else {
      setFailed(true);
    }
    setScanning(false);
  };

  const intact = chain.ok;
  return (
    <div className="relative -mx-16 -mb-16 -mt-12 px-16 pb-16 pt-12">
      <span
        ref={sweep}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(100deg,transparent_30%,rgb(255_255_255/0.12)_50%,transparent_70%)] opacity-0"
      />
      <div
        ref={links}
        role="img"
        aria-label={t("homeAdmin.integrity.chainLabel")}
        className="flex items-center gap-4"
      >
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const cut = !intact && i === CUT_AFTER;
          return (
            <span
              key={i}
              className={cx(
                "h-8 flex-1 rounded-full",
                cut
                  ? "mx-8 border-2 border-dashed border-on-grad bg-transparent"
                  : !intact && i > CUT_AFTER
                    ? "bg-on-grad/40"
                    : "bg-on-grad",
              )}
            />
          );
        })}
      </div>

      <div className="mt-16 flex items-start gap-12">
        <span className="mt-4 grid size-32 shrink-0 place-items-center rounded-full bg-on-grad text-ink">
          {intact ? (
            <CheckIcon className="size-16" aria-hidden="true" />
          ) : (
            <AlertIcon className="size-16" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-headline text-on-grad">
            {intact ? t("homeAdmin.integrity.intact") : t("homeAdmin.integrity.broken")}
          </p>
          <p className="mt-4 max-w-measure text-body text-on-grad-sub">
            {intact
              ? t("homeAdmin.integrity.intactText")
              : t("homeAdmin.integrity.brokenText", { seq: chain.first_broken_seq ?? 0 })}
          </p>
        </div>
      </div>

      <dl className="mt-20 grid grid-cols-2 gap-16">
        <div className="min-w-0">
          <dt className="text-small text-on-grad-sub">{t("homeAdmin.integrity.events")}</dt>
          <dd className="text-headline font-extrabold text-on-grad">
            <CountUp value={chain.events} />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-small text-on-grad-sub">{t("homeAdmin.integrity.unlogged")}</dt>
          <dd className="text-headline font-extrabold text-on-grad">
            <CountUp value={chain.unlogged_grades} />
          </dd>
        </div>
      </dl>
      {chain.unlogged_grades > 0 ? (
        <p className="mt-8 max-w-measure text-small text-on-grad-sub">
          {t("homeAdmin.integrity.unloggedNote")}
        </p>
      ) : null}

      <div className="mt-20 flex flex-wrap items-center gap-x-16 gap-y-8">
        <Button variant="secondary" onClick={check} loading={scanning}>
          {scanning ? t("homeAdmin.integrity.checking") : t("homeAdmin.integrity.check")}
        </Button>
        <span className="text-small text-on-grad-sub">
          {t("homeAdmin.integrity.checkedAt", { time: checkedAt })}
        </span>
      </div>
      {failed ? (
        <p role="alert" className="mt-8 rounded-md bg-surface px-12 py-8 text-small text-ink">
          {t("home.blockErrorText")}
        </p>
      ) : null}
      <p role="status" className="sr-only">
        {scanning
          ? t("homeAdmin.integrity.checking")
          : intact
            ? t("homeAdmin.integrity.resultIntact", { events: chain.events })
            : t("homeAdmin.integrity.resultBroken", { seq: chain.first_broken_seq ?? 0 })}
      </p>
    </div>
  );
}

/**
 * Mirrors `ChainBody` row by row, with each bar inside the same text style as the line it
 * stands for, so the block keeps its height when the chain arrives.
 */
function IntegritySkeleton() {
  // One line of the surrounding text style: as tall as its line, the bar centred in it.
  const bar = (width: string) => (
    <span className="flex h-[1lh] items-center">
      <Skeleton className={`h-[0.7em] ${width} bg-on-grad/25!`} />
    </span>
  );
  return (
    <div aria-hidden="true">
      <Skeleton className="h-8 w-full bg-on-grad/25!" />
      <div className="mt-16 flex items-start gap-12">
        <Skeleton className="mt-4 size-32 shrink-0 rounded-full bg-on-grad/25!" />
        <div className="min-w-0 flex-1">
          <div className="text-headline">{bar("w-1/2")}</div>
          <div className="mt-4 max-w-measure text-body">
            {bar("w-full")}
            {bar("w-full")}
            {bar("w-3/5")}
          </div>
        </div>
      </div>
      <div className="mt-20 grid grid-cols-2 gap-16">
        {[0, 1].map((i) => (
          <div key={i}>
            <div className="text-small">{bar("w-3/4")}</div>
            <div className="text-headline font-extrabold">{bar("w-1/3")}</div>
          </div>
        ))}
      </div>
      <div className="mt-20 flex items-center gap-16">
        <Skeleton className="h-40 w-[9rem] bg-on-grad/25!" />
        <div className="text-small">{bar("w-[7rem]")}</div>
      </div>
    </div>
  );
}

export function IntegrityBlock() {
  const { t } = useLocale();
  const { me } = useAuth();
  const allowed = canSee(me?.role);
  const load = useHomeLoad(
    (api) => (allowed ? api.grades.verifyChain() : Promise.resolve(null)),
    [allowed],
  );
  if (!allowed) return null;
  return (
    <HomeBlock
      index={0}
      tone="hero"
      title={t("homeAdmin.integrity.title")}
      state={load.state}
      onRetry={load.retry}
      skeleton={<IntegritySkeleton />}
      className="animate-grad-drift lg:col-span-7"
    >
      {load.data ? <ChainBody initial={load.data} /> : null}
    </HomeBlock>
  );
}
