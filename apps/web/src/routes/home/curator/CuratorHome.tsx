import { useLocale } from "../../../lib/i18n";
import { HomeGrid } from "../HomeBlock";
import { ChangesBlock } from "./ChangesBlock";
import { GroupsBlock } from "./GroupsBlock";
import { TodayBlock } from "./TodayBlock";

/**
 * Curator home: what happens in my groups today, how each group stands, and what changed
 * in their grades lately. The low-score tile of the plan is not built: no rule defines a low score.
 */
export default function CuratorHome() {
  const { t } = useLocale();
  return (
    <>
      <h2 className="sr-only">{t("homeCurator.title")}</h2>
      <HomeGrid>
        <TodayBlock index={0} className="lg:col-span-7" />
        <GroupsBlock index={1} className="lg:col-span-5" />
        <ChangesBlock index={2} className="lg:col-span-12" />
      </HomeGrid>
    </>
  );
}
