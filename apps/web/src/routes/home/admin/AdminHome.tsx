import { useAuth } from "../../../lib/useAuth";
import { BestStudentsBlock } from "../BestStudentsBlock";
import { HomeGrid } from "../HomeBlock";
import { AnomaliesBlock } from "./AnomaliesBlock";
import { GlanceBlock } from "./GlanceBlock";
import { IntegrityBlock } from "./IntegrityBlock";
import { RecordsBlock } from "./RecordsBlock";
import { RoomsBlock } from "./RoomsBlock";

/**
 * University admin home: the integrity of the grade journal first (the trust story of the
 * product), then its mass-correction anomalies (hidden with nothing to report), the
 * university in numbers, the latest journal records and room load.
 */
export default function AdminHome() {
  const { me } = useAuth();
  return (
    <HomeGrid>
      <IntegrityBlock />
      <GlanceBlock />
      <AnomaliesBlock />
      <RecordsBlock />
      <div className="grid content-start gap-16 lg:col-span-5">
        {me?.role === "platform_admin" ? null : <BestStudentsBlock index={3} />}
        <RoomsBlock />
      </div>
    </HomeGrid>
  );
}
