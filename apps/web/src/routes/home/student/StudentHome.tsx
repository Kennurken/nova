import { useLocale } from "../../../lib/i18n";
import { HomeBlock, HomeGrid } from "../HomeBlock";

/** Placeholder: the real page replaces this file (see ../README.md). */
export default function StudentHome() {
  const { t } = useLocale();
  return (
    <HomeGrid>
      <HomeBlock index={0} title={t("homeStudent.title")} state="ready" className="lg:col-span-12">
        <p className="text-sub">{t("homeStudent.title")}</p>
      </HomeBlock>
    </HomeGrid>
  );
}
