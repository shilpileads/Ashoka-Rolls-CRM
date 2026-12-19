// Sorts every company into Paper / Printing / Textile / OEM (or the closest other industry) with a small AI model. App STOPPED.
//   npx tsx --env-file=.env.local scripts/industry-ai.ts        -> reads and stores the answers only (table client_industry_ai)
import { query, run } from "../src/lib/db";
import { askJson } from "../src/lib/triage";

const PROMPT = (c: { name: string; city: string | null; subjects: string[]; rolls: string[] }) =>
  `Ashoka Rolls LLP makes and re-coats industrial rollers. Decide which industry this company is in, from its name and what it asked us for.
Company: ${c.name}${c.city ? ` (${c.city})` : ""}
Their enquiries: ${c.subjects.join(" | ") || "none"}
Roll types: ${c.rolls.join(", ") || "unknown"}
Reply with ONE JSON object only: {"industry":"paper"|"printing"|"textile"|"oem"|"steel_metals"|"plastics_chem"|"other","conf":0..1}
- paper: paper / board / tissue / kraft mills AND paper packaging and converting (corrugated boxes, cartons, laminates, labels on paper).
- printing: printers, publishers, newspapers, printing presses.
- textile: textile, yarn, fabric, denim, processing, spinning mills.
- oem: companies that make machinery or equipment (paper machines, printing machines, engineering firms) and buy rolls for their own machines, or roller traders/fabricators.
- steel_metals, plastics_chem: only when it clearly is one of those and none of the four above fits. Otherwise "other".`;

(async () => {
  await run("CREATE TABLE IF NOT EXISTS client_industry_ai (client_id int PRIMARY KEY, result jsonb NOT NULL, made_at timestamptz DEFAULT now())");
  const todo = await query<{ id: number; name: string; city: string | null }>(
    "SELECT c.id, c.name, NULL::text AS city FROM clients c WHERE c.name NOT ILIKE 'unknown%' AND NOT EXISTS (SELECT 1 FROM client_industry_ai a WHERE a.client_id=c.id) ORDER BY c.id");
  console.log("companies to sort:", todo.length);
  let i = 0, n = 0, failed = 0;
  const work = async () => {
    for (;;) {
      const c = todo[i++]; if (!c) return;
      const subjects = (await query<{ s: string }>("SELECT DISTINCT left(subject,80) s FROM enquiries WHERE client_id=$1 AND subject IS NOT NULL LIMIT 4", [c.id])).map((r) => r.s);
      const rolls = (await query<{ t: string }>("SELECT DISTINCT r.roll_type t FROM enquiry_rolls r JOIN enquiries e ON e.id=r.enquiry_id WHERE e.client_id=$1 AND r.roll_type IS NOT NULL LIMIT 4", [c.id])).map((r) => r.t);
      const r = await askJson(PROMPT({ name: c.name, city: c.city, subjects, rolls }), 150);
      if (r && typeof r.industry === "string") await run("INSERT INTO client_industry_ai (client_id, result) VALUES ($1,$2) ON CONFLICT (client_id) DO UPDATE SET result=$2", [c.id, JSON.stringify(r)]); else failed++;
      if (++n % 100 === 0) console.log(`  ${n}/${todo.length}`);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  console.log(`done ${n}, no answer ${failed}`);
  process.exit(0);
})();
