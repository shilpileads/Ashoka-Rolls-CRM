// Where is this company? Looked up on the web ONCE for a company the app holds no location for (no city, state or address, and no invoices), and kept on the company.
// Used to suggest which of our units (Kheda or Ghaziabad) should quote it. Never overwrites a city / state that is already there.
import { one, run } from "./db";

const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_RESEARCH_MODEL?.trim() || "claude-sonnet-5-5";

export interface Location { city: string | null; state: string | null; country: string | null; note: string | null }

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= run("CREATE TABLE IF NOT EXISTS client_location_lookup (client_id int PRIMARY KEY, result jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())"));

/** The location of a company: from an earlier lookup, else a web search now (about 10-30 s, only the first time). Returns null when it could not be found. */
export async function ensureLocation(clientId: number, name: string): Promise<Location | null> {
  await ensure();
  const prev = await one<{ result: Location & { found: boolean }; age: number }>("SELECT result, extract(epoch from now()-at)::float8 AS age FROM client_location_lookup WHERE client_id=$1", [clientId]);
  if (prev && (prev.result.found || prev.age < 7 * 86400)) return prev.result.found ? prev.result : null;   // a failed lookup is tried again after a week
  if (!KEY()) return null;
  const prompt = `Use web search to find where this Indian industrial company is located (its factory / mill if known, else its registered office): "${name}". It is a customer of Ashoka Rolls (industrial rollers for paper mills and similar plants).
Reply with ONE JSON object only: {"city":"","state":"","country":"","note":"one short sentence on what you found, and whether it is the factory or only the registered office"}. Use "" for what you could not find. Do not guess.`;
  let loc: Location | null = null;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": KEY()!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL(), max_tokens: 800, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }], messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(45_000),
    });
    if (r.ok) {
      const j = (await r.json()) as { content?: { type: string; text?: string }[] };
      const t = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n"), a = t.indexOf("{"), b = t.lastIndexOf("}");
      if (a >= 0 && b > a) { const o = JSON.parse(t.slice(a, b + 1)) as Partial<Location>; if (o.city || o.state) loc = { city: o.city?.trim() || null, state: o.state?.trim() || null, country: o.country?.trim() || null, note: o.note?.trim() || null }; }
    }
  } catch { /* not found this time */ }
  await run("INSERT INTO client_location_lookup (client_id, result) VALUES ($1,$2) ON CONFLICT (client_id) DO UPDATE SET result=$2, at=now()", [clientId, JSON.stringify({ ...(loc ?? { city: null, state: null, country: null, note: null }), found: !!loc })]);
  if (loc) await run("UPDATE clients SET city=COALESCE(NULLIF(city,''), $2), state=COALESCE(NULLIF(state,''), $3) WHERE id=$1", [clientId, loc.city, loc.state]);
  return loc;
}
