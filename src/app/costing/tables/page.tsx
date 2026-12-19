import { actingUser } from "@/lib/session";
import { loadTables } from "@/lib/costDash/store";
import { PageHead } from "@/components/ui";
import TablesEditor from "@/components/costdash/TablesEditor";

export const dynamic = "force-dynamic";

/** The lookup tables behind the costing dashboards. Editable by an admin; every save is a new version, so a costing made earlier still shows the numbers it was approved with. */
export default async function CostingTables() {
  const { me } = await actingUser();
  const { tables, versions } = await loadTables();
  return (
    <>
      <PageHead title="Costing tables" sub="Rates and weights the costing dashboards use. Change a value, save it as a new version; costings already approved keep the version they used." />
      <TablesEditor tables={tables as unknown as Record<string, Record<string, string | number | null>[]>} versions={versions as Record<string, number>} canEdit={me?.role === "admin"} />
    </>
  );
}
