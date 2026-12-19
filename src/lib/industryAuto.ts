import { query, run } from "./db";
import { askJson } from "./triage";

/** The app marks the industry of a company by itself: for companies that have an enquiry and no industry it asks the AI (name, what they asked for, their mail address) and,
 *  when it is sure (0.75 or more), fills it in as an AI choice (the person can change it any time). Anything less sure is kept as a SUGGESTION that the dashboard asks about. */
const MAP: Record<string, string> = { paper: "Paper & Board", packaging: "Packaging", printing: "Printing & Publishing", textile: "Textiles", oem: "OEM / Machinery", steel_metals: "Steel & Metals", plastics_chem: "Plastics, Rubber & Chemicals", other: "Other" };
export const industryFromKey = (k: unknown): string | null => (typeof k === "string" ? MAP[k] ?? null : null);

export async function fillIndustries(max = 6): Promise<number> {
  await run("CREATE TABLE IF NOT EXISTS client_industry_ai (client_id int PRIMARY KEY, result jsonb NOT NULL, made_at timestamptz DEFAULT now())");
  const todo = await query<{ id: number; name: string }>(
    `SELECT c.id, c.name FROM clients c
     WHERE NOT c.hidden AND NOT c.not_a_company AND (c.industry IS NULL OR c.industry='') AND c.name NOT ILIKE 'unknown%' AND c.name NOT ILIKE 'unsorted%'
       AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL)
       AND NOT EXISTS (SELECT 1 FROM client_industry_ai a WHERE a.client_id=c.id AND a.made_at > now() - interval '30 days')
     ORDER BY (SELECT max(e.enquiry_date) FROM enquiries e WHERE e.client_id=c.id) DESC NULLS LAST LIMIT $1`, [max]);
  let n = 0;
  for (const c of todo) {
    const subjects = (await query<{ s: string }>("SELECT DISTINCT left(subject,90) s FROM enquiries WHERE client_id=$1 AND subject IS NOT NULL LIMIT 4", [c.id])).map((r) => r.s);
    const rolls = (await query<{ t: string }>("SELECT DISTINCT r.roll_type t FROM enquiry_rolls r JOIN enquiries e ON e.id=r.enquiry_id WHERE e.client_id=$1 AND r.roll_type IS NOT NULL LIMIT 4", [c.id])).map((r) => r.t);
    const domains = (await query<{ d: string }>("SELECT DISTINCT split_part(lower(email),'@',2) d FROM contacts WHERE client_id=$1 AND email LIKE '%@%' LIMIT 3", [c.id])).map((r) => r.d).filter((d) => d && !/gmail|yahoo|outlook|hotmail|rediff/.test(d));
    const r = await askJson(
      `Ashoka Rolls LLP makes and re-coats industrial rollers and also supplies machine spares. Decide which INDUSTRY this company is in (what the company itself does or makes), from its name, its mail address and what it asked us for.
Company: ${c.name}
Mail domain: ${domains.join(", ") || "unknown"}
Their enquiries: ${subjects.join(" | ") || "none"}
Roll types: ${rolls.join(", ") || "unknown"}
Reply with ONE JSON object only: {"industry":"paper"|"packaging"|"printing"|"textile"|"oem"|"steel_metals"|"plastics_chem"|"other","conf":0..1}
- paper: paper, board, tissue, kraft mills. packaging: boxes, cartons, laminates, pouches, labels. printing: printers, publishers, newspapers, printing presses and companies that BUY or deal in printing-press parts.
- textile: textile, yarn, fabric, denim. oem: companies that make or trade machinery / equipment / spares, or roller fabricators. steel_metals; plastics_chem: plastics, rubber, chemicals, rubber-roller makers. Otherwise "other". conf = how sure you are.`, 150);
    if (!r || typeof r.industry !== "string") continue;
    await run("INSERT INTO client_industry_ai (client_id, result) VALUES ($1,$2) ON CONFLICT (client_id) DO UPDATE SET result=$2, made_at=now()", [c.id, JSON.stringify(r)]);
    const ind = industryFromKey(r.industry), conf = Number(r.conf) || 0;
    if (ind && conf >= 0.75) { await run("UPDATE clients SET industry=$2, industry_src='ai' WHERE id=$1 AND (industry IS NULL OR industry='')", [c.id, ind]); n++; }
  }
  return n;
}
