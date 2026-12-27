// Where a company is: the rule is, in this order, 1) the address kept in the app (from Tally or typed), 2) the place on its earlier quotations,
// 3) the web (the company's own registered / factory address), kept after the first look so the web is asked once. Never guessed.
import { one, query, run } from "./db";

export interface Loc { text: string; src: "tally" | "history" | "web" | null; note: string }
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s*\n\s*/g, ", ").replace(/[,\s]+$/, "").trim();
const join = (a: (string | null | undefined)[]) => a.map(clean).filter((x, k, all) => x && all.findIndex((y) => y.toLowerCase().includes(x.toLowerCase()) && y.length > x.length) < 0 && all.indexOf(x) === k).join(", ");

async function webTable() { await run("CREATE TABLE IF NOT EXISTS client_location_web (client_id int PRIMARY KEY, found boolean NOT NULL, address text, city text, state text, source_url text, made_at timestamptz NOT NULL DEFAULT now())").catch(() => {}); }

async function fromWeb(clientId: number, name: string): Promise<Loc | null> {
  await webTable();
  const c = await one<{ found: boolean; address: string | null; city: string | null; state: string | null; source_url: string | null; age_h: number }>("SELECT found, address, city, state, source_url, extract(epoch FROM now()-made_at)/3600 AS age_h FROM client_location_web WHERE client_id=$1::int", [clientId]).catch(() => null);
  const show = (x: { address: string | null; city: string | null; state: string | null; source_url: string | null }): Loc => ({ text: join([x.address, x.city, x.state]), src: "web", note: `from the web${x.source_url ? " (" + x.source_url + ")" : ""}: please confirm` });
  if (c?.found) return show(c);
  if (c && !c.found && c.age_h < 24) return null;   // looked yesterday or today and found nothing: not again so soon
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5", max_tokens: 1200,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
        messages: [{ role: "user", content: `Find where the Indian paper mill / company "${name}" is: its registered office or mill (factory) address. Use only what a real web page says (company site, IndiaMART, a government or business register). If you are not sure it is the same company, say not found. Reply with ONLY this JSON: {"found": true|false, "address": "street / area or empty", "city": "", "state": "", "source_url": ""}` }],
      }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { content?: { type: string; text?: string }[] };
    const txt = (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const m = /\{[\s\S]*\}/.exec(txt); if (!m) return null;
    const o = JSON.parse(m[0]) as { found?: boolean; address?: string; city?: string; state?: string; source_url?: string };
    const ok = !!o.found && !!(clean(o.city) || clean(o.address));
    await run("INSERT INTO client_location_web (client_id, found, address, city, state, source_url, made_at) VALUES ($1::int,$2::boolean,$3::text,$4::text,$5::text,$6::text, now()) ON CONFLICT (client_id) DO UPDATE SET found=$2::boolean, address=$3::text, city=$4::text, state=$5::text, source_url=$6::text, made_at=now()",
      [clientId, ok, clean(o.address), clean(o.city), clean(o.state), clean(o.source_url)]).catch(() => {});
    return ok ? show({ address: clean(o.address), city: clean(o.city), state: clean(o.state), source_url: clean(o.source_url) }) : null;
  } catch { return null; }
}

export async function resolveLocation(enquiryId: number): Promise<Loc> {
  const e = await one<{ client_id: number; name: string; e_addr: string | null; e_city: string | null; e_state: string | null; c_addr: string | null; c_city: string | null; c_state: string | null; code: string | null }>(
    `SELECT c.id AS client_id, c.name, ad.address AS e_addr, ad.city AS e_city, ad.state AS e_state, c.address AS c_addr, c.city AS c_city, c.state AS c_state, c.client_code AS code
     FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN client_addresses ad ON ad.id=e.address_id WHERE e.id=$1::int`, [enquiryId]);
  if (!e) return { text: "", src: null, note: "" };
  // 1 the address kept in the app (Tally import or typed): the enquiry's own address first, then the company's, then any address of the company
  const other = await one<{ address: string | null; city: string | null; state: string | null }>("SELECT address, city, state FROM client_addresses WHERE client_id=$1::int AND (COALESCE(address,'')<>'' OR COALESCE(city,'')<>'') ORDER BY id LIMIT 1", [e.client_id]).catch(() => null);
  const have = [{ a: e.e_addr, c: e.e_city, s: e.e_state }, { a: e.c_addr, c: e.c_city, s: e.c_state }, { a: other?.address, c: other?.city, s: other?.state }].find((x) => clean(x.a) || clean(x.c));
  if (have) return { text: join([have.a, have.c, have.s]), src: "tally", note: e.code ? "from the Tally address" : "from the address kept in the app" };
  // 2 earlier quotations: the place they were made out to
  const q = await query<{ p: string }>("SELECT q.bill_to_place AS p FROM quotes q JOIN enquiries x ON x.id=q.enquiry_id WHERE x.client_id=$1::int AND COALESCE(q.bill_to_place,'')<>'' ORDER BY q.id DESC LIMIT 1", [e.client_id]).catch(() => []);
  if (q[0]?.p) return { text: clean(q[0].p), src: "history", note: "from an earlier quotation" };
  // 3 the web (asked once, then kept)
  const w = await fromWeb(e.client_id, e.name);
  if (w && w.text) return w;
  // only a state is known
  const st = clean(e.e_state) || clean(e.c_state);
  return { text: st, src: null, note: st ? "only the state is known" : "" };
}
