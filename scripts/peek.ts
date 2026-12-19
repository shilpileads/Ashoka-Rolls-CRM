// Time the real list functions (run with the web app stopped): npx tsx scripts/peek.ts
import { listEnquiries, listSalesManagers, segmentOptions, listClientsForPicker } from "../src/lib/data";
import { industryOptions } from "../src/lib/dashboardData";
import { trackerRows, clientRows } from "../src/lib/tracker";
import { parseFilters } from "../src/lib/filters";

async function main() {
  const t = async (label: string, fn: () => Promise<unknown>) => {
    const s = Date.now();
    const r = (await fn()) as { length?: number; rows?: unknown[] };
    console.log(`${String(Date.now() - s).padStart(6)} ms  ${label}  ${r?.length ?? r?.rows?.length ?? ""}`);
  };
  await t("listEnquiries limit 2000", () => listEnquiries({ limit: 2000 }));
  await t("listEnquiries again (cached)", () => listEnquiries({ limit: 2000 }));
  await t("listEnquiries won", () => listEnquiries({ status: "won", limit: 2000 }));
  await t("segmentOptions", () => segmentOptions());
  await t("industryOptions", () => industryOptions());
  await t("listClientsForPicker", () => listClientsForPicker());
  await t("listSalesManagers", () => listSalesManagers());
  const { f } = parseFilters({ period: "all" });
  await t("trackerRows all (100)", () => trackerRows(f, { limit: 100 }));
  await t("clientRows all (100)", () => clientRows(f, { limit: 100 }));
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
