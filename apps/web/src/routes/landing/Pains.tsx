import { useLocale } from "../../lib/i18n";

const PAINS = ["room", "free", "curator", "grades"] as const;

/**
 * "Sound familiar?" (A03): one column of four pains, each with Nova's answer beside it.
 * No cards: two aligned columns, "today" on the left and "in Nova" on the right.
 */
export function Pains() {
  const { t } = useLocale();
  return (
    <div>
      <div
        aria-hidden="true"
        className="hidden grid-cols-2 gap-48 border-b border-line-strong pb-12 text-small font-semibold text-sub stack:grid"
      >
        <span>{t("landing.pains.now")}</span>
        <span>{t("landing.pains.nova")}</span>
      </div>
      <ul className="divide-y divide-line">
        {PAINS.map((key) => (
          <li key={key} className="grid gap-12 py-24 stack:grid-cols-2 stack:gap-48">
            <div className="grid content-start gap-6">
              <h3 className="text-lead font-bold">{t(`landing.pains.items.${key}.title`)}</h3>
              <p className="max-w-[34rem] text-sub">{t(`landing.pains.items.${key}.text`)}</p>
            </div>
            <p className="grid content-start gap-4 max-w-[34rem]">
              <span className="text-small font-semibold text-sub stack:sr-only">
                {t("landing.pains.nova")}
              </span>
              <span>{t(`landing.pains.items.${key}.nova`)}</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
