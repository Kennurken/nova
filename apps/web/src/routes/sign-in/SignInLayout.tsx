import { withReload } from "../../lib/chunkReload";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { useLocale } from "../../lib/i18n";
import { SignInLanguage } from "./SignInLanguage";

// Checked locally for the same reason as in `SignIn.tsx`: only a literal computed in this
// file folds the ternary away, so a real build never ships the demo university.
const DEMO_MODE = (import.meta.env.VITE_DEMO as string | undefined) === "1";
const RoomPanel = DEMO_MODE
  ? lazy(withReload(() => import("./RoomPanel").then((m) => ({ default: m.RoomPanel }))))
  : null;
const ParticleStage = DEMO_MODE ? null : lazy(withReload(() => import("../../ui/ParticleStage")));

/** Left half from 900 px: the brand moment, and in the demo build the live room plate. Outside
 * it (the real build) there is no live plate to show, so the N mark fills the space instead
 * (DSN-053 found this panel reading as empty/half-loaded on the real build otherwise). */
function Panel() {
  const { t } = useLocale();
  return (
    <div
      aria-hidden="true"
      className="relative hidden flex-col gap-32 overflow-hidden bg-[image:var(--grad-quiet)] animate-grad-drift px-48 py-48 text-on-grad stack:flex"
    >
      <div className="relative grid max-w-[34ch] gap-12">
        <h2 className="text-login-title font-bold text-balance">{t("signIn.side.title")}</h2>
        <p className="text-on-grad-sub">{t("signIn.side.lede")}</p>
      </div>
      {RoomPanel ? (
        <div className="mt-auto">
          <Suspense fallback={null}>
            <RoomPanel />
          </Suspense>
        </div>
      ) : ParticleStage ? (
        <div className="grid grow place-items-center">
          <Suspense fallback={null}>
            <ParticleStage words={["N"]} dots={420} tone="onGradient" className="size-full" />
          </Suspense>
        </div>
      ) : null}
    </div>
  );
}

export interface SignInLayoutProps {
  children: ReactNode;
}

/** Split screen: the room panel on the left, the form on the right; one column below 900 px (Ken, 2026-12-19: the mirror of direction A — reads better next to the particle mark, which now also leads this way). */
export function SignInLayout({ children }: SignInLayoutProps) {
  const { t } = useLocale();
  useEffect(() => {
    document.title = `${t("action.signIn")} | ${t("app.name")}`;
  }, [t]);
  return (
    <div className="grid min-h-page stack:grid-cols-[1fr_minmax(0,480px)]">
      <Panel />
      <main className="grid content-center gap-20 bg-surface px-20 py-32 stack:px-48">
        <div className="flex items-center justify-between gap-12">
          <div className="flex items-center gap-10">
            <span
              aria-hidden="true"
              className="grid size-24 place-items-center rounded-sm bg-signal text-body font-extrabold text-on-signal"
            >
              N
            </span>
            <span translate="no" className="text-brand font-extrabold text-ink">
              {t("app.name")}
            </span>
          </div>
          <SignInLanguage />
        </div>
        {children}
      </main>
    </div>
  );
}
