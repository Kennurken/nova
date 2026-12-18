import { HomeGrid } from "../HomeBlock";
import { ChangesBlock } from "./ChangesBlock";
import { GroupsBlock } from "./GroupsBlock";
import { SignalsBlock } from "./SignalsBlock";
import { TodayBlock } from "./TodayBlock";

/**
 * Curator home: what happens in my groups today, how each group stands, who in them needs
 * attention (DF9), and what changed in their grades lately. The low-score tile of the plan
 * is not built: no rule defines a low score.
 */
export default function CuratorHome() {
  return (
    <HomeGrid>
      <TodayBlock index={0} className="lg:col-span-7" />
      <GroupsBlock index={1} className="lg:col-span-5" />
      <SignalsBlock index={2} className="lg:col-span-12" />
      <ChangesBlock index={3} className="lg:col-span-12" />
    </HomeGrid>
  );
}
