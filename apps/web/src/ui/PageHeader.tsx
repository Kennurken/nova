import { useEffect, type ReactNode } from "react";
import { useT } from "../lib/i18n";

export interface PageHeaderProps {
  title: string;
  lede?: ReactNode;
  actions?: ReactNode;
}

/** Page title (the one h1), a short lede and page actions. Also sets the tab title. */
export function PageHeader({ title, lede, actions }: PageHeaderProps) {
  const t = useT();
  useEffect(() => {
    document.title = `${title} | ${t("app.name")}`;
  }, [title, t]);

  return (
    <div className="mb-24 flex flex-wrap items-end justify-between gap-16">
      <div className="min-w-0">
        <h1 className="text-page-title font-bold">{title}</h1>
        {lede ? <p className="mt-4 max-w-measure text-sub">{lede}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-8">{actions}</div> : null}
    </div>
  );
}
