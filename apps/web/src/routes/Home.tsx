import { Link } from "@tanstack/react-router";
import { useT } from "../lib/i18n";
import { buttonClass } from "../ui/Button";
import { PageHeader } from "../ui/PageHeader";
import { Panel } from "../ui/Panel";
import { EmptyState } from "../ui/States";

export function Home() {
  const t = useT();
  return (
    <>
      <PageHeader title={t("nav.home")} />
      <Panel className="max-w-content">
        <EmptyState
          title={t("home.emptyTitle")}
          text={t("home.emptyText")}
          action={
            <Link to="/_kit" className={buttonClass("secondary")}>
              {t("home.openKit")}
            </Link>
          }
        />
      </Panel>
    </>
  );
}
