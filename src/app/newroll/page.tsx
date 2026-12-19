import { query } from "@/lib/db";
import { listSalesManagers } from "@/lib/data";
import { createManualEnquiry } from "@/lib/manualEnquiry";
import { PageHead } from "@/components/ui";
import NewRollBuilder from "@/components/NewRollBuilder";

export const dynamic = "force-dynamic";
const SOURCES = ["Email", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Exhibition", "Visit / walk-in", "Reference", "Website", "IndiaMART", "Other"];

/** A new-roll enquiry and its costing in one place: read the message and drawing, every size and weight worked out by the rules, then saved as an enquiry with its quotation. */
export default async function NewRoll() {
  const [managers, rates, clients, steel] = await Promise.all([
    listSalesManagers(),
    query<{ work_type: string; roll_type: string; coating: string; section: string | null; thickness: string | null; hardness: string | null; min_rate: number; std_rate: number; dia_from: number | null; dia_to: number | null }>(
      "SELECT work_type, roll_type, coating, section, thickness, hardness, min_rate::float8 AS min_rate, std_rate::float8 AS std_rate, dia_from::float8 AS dia_from, dia_to::float8 AS dia_to FROM rate_card WHERE work_type IN ('Recoating','Grinding') AND coating IS NOT NULL ORDER BY id"),
    query<{ name: string }>("SELECT name FROM clients WHERE NOT hidden AND NOT not_a_company ORDER BY name"),
    query<{ rs_per_kg: number }>("SELECT DISTINCT rs_per_kg::float8 AS rs_per_kg FROM steel_rates WHERE kind='shaft' ORDER BY 1"),
  ]);
  return (
    <>
      <PageHead title="Quotation" sub="" />
      <NewRollBuilder managers={managers.map((u) => ({ id: u.id, name: u.name }))} rates={rates} clientNames={clients.map((c) => c.name)} sources={SOURCES}
        shaftRates={steel.map((s) => s.rs_per_kg)} action={createManualEnquiry} today={new Date().toISOString().slice(0, 10)} />
    </>
  );
}
