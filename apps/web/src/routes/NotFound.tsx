import { Link, useRouter } from "@tanstack/react-router";
import { useT } from "../lib/i18n";
import { Button, buttonClass } from "../ui/Button";

/**
 * An address no screen answers (FE9): the door plate says 404, the line says what
 * happened, and the way on is home or back. No shell around it: the visitor may be
 * signed out, and the home link takes them to the site or the cabinet as fits.
 */
export function NotFound() {
  const t = useT();
  const router = useRouter();
  const canGoBack = router.history.canGoBack();
  return (
    <main
      id="main"
      className="grid min-h-page place-items-center px-content-x-compact py-content-y-compact"
    >
      <div className="grid max-w-measure justify-items-start gap-16">
        <span
          role="img"
          aria-label={t("notFound.plate")}
          className="inline-flex min-w-plate rounded-sm bg-plate px-20 py-16 text-plate-xl font-extrabold text-on-plate tabular-nums"
        >
          <span aria-hidden="true">404</span>
        </span>
        <h1 className="text-headline text-balance">{t("notFound.title")}</h1>
        <p className="text-lead text-pretty text-sub">{t("notFound.text")}</p>
        <div className="mt-8 flex flex-wrap gap-8">
          <Link to="/" className={buttonClass("primary")}>
            {t("notFound.home")}
          </Link>
          {canGoBack ? (
            <Button variant="secondary" onClick={() => router.history.back()}>
              {t("action.back")}
            </Button>
          ) : null}
        </div>
      </div>
    </main>
  );
}
