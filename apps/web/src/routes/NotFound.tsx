import { Link } from "@tanstack/react-router";
import { useT } from "../lib/i18n";
import { buttonClass } from "../ui/Button";
import { PageHeader } from "../ui/PageHeader";

export function NotFound() {
  const t = useT();
  return (
    <>
      <PageHeader title={t("error.notFound")} />
      <Link to="/" className={buttonClass("secondary")}>
        {t("nav.home")}
      </Link>
    </>
  );
}
