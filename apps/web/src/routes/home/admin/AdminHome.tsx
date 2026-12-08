import { HomeGrid } from "../HomeBlock";
import { GlanceBlock } from "./GlanceBlock";
import { IntegrityBlock } from "./IntegrityBlock";
import { RecordsBlock } from "./RecordsBlock";
import { RoomsBlock } from "./RoomsBlock";

/**
 * University admin home: the integrity of the grade journal first (the trust story of the
 * product), then the university in numbers, the latest journal records and room load.
 */
export default function AdminHome() {
  return (
    <HomeGrid>
      <IntegrityBlock />
      <GlanceBlock />
      <RecordsBlock />
      <RoomsBlock />
    </HomeGrid>
  );
}
