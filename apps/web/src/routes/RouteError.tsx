import { Link, type ErrorComponentProps } from "@tanstack/react-router";
import { isChunkLoadError } from "../lib/chunkReload";
import { useT } from "../lib/i18n";
import { cx } from "../lib/cx";
import { Button, buttonClass } from "../ui/Button";

/**
 * A screen that failed to open. The common case is a tab left open across a deploy whose
 * chunk reload already ran once (lib/chunkReload.ts): it says a new version is out and
 * offers the reload. Anything else gets the plain "could not open" line. Inside the cabinet
 * it fills the shell's main; at the root (`standalone`) it is the main itself.
 */
export function RouteError({
  error,
  standalone = false,
}: ErrorComponentProps & { standalone?: boolean }) {
  const t = useT();
  const stale = isChunkLoadError(error);
  const Root = standalone ? "main" : "div";
  return (
    <Root
      id={standalone ? "main" : undefined}
      className={cx(
        "grid place-items-center px-content-x-compact py-content-y-compact",
        standalone && "min-h-page",
      )}
    >
      <div role="alert" className="grid max-w-measure justify-items-start gap-16">
        <h1 className="text-headline text-balance">
          {t(stale ? "routeError.staleTitle" : "routeError.title")}
        </h1>
        <p className="text-lead text-pretty text-sub">
          {t(stale ? "routeError.staleText" : "routeError.text")}
        </p>
        <div className="mt-8 flex flex-wrap gap-8">
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t("routeError.reload")}
          </Button>
          <Link to="/" reloadDocument className={buttonClass("secondary")}>
            {t("notFound.home")}
          </Link>
        </div>
      </div>
    </Root>
  );
}

export function RootError(props: ErrorComponentProps) {
  return <RouteError {...props} standalone />;
}
