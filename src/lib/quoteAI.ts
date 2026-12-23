// Makes a quotation from a few plain words ("quotation for BILT Yamunanagar, recoat size press top roll ash rock 600 x 3180 at Rs 8, from Ghaziabad").
// The AI only reads the words into a small JSON "spec"; everything else (client match, numbering, rates, prices, terms) is done here from the app's own data.
import { one, query, run } from "./db";
import { financialYear, fmtQuoteNoQ, nextQuoteNumber, noBase, suggestQuotePrefix } from "./quoteNo";
import { suggestUnit } from "./unitPick";
import { refLabel } from "./clientRef";
import { listAddresses, placeOf } from "./addresses";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
export const quoteAiConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export interface SpecLine {
  work: "Recoating" | "Grinding" | "Repair" | "New roll" | "Other";
  roller: string | null; display: string | null; coating: string | null;
  dia: number | null; fl: number | null; qty: number;
  rate: number | "min" | "std" | null; price: number | null; description: string | null;
  /** roll details printed / used in costing: pipe outer dia, pipe wall thickness, bearing no., bearing centre (mm) */
  od?: number | null; thk?: number | null; bearing_no?: string | null; bearing_centre?: number | null;
}
export interface QuoteSpec {
  company: string; city: string | null; state: string | null; attn: string | null;
  date: string | null; series: string | null; number: number | null; unit: "ghaziabad" | "ahmedabad" | null; gst: number | null;
  validity: string | null; delivery: string | null; rate: string | null; payment: string | null; extra: string | null;
  show_total: boolean | null; sales?: string | null; mfg?: string[] | null; lines: SpecLine[]; notes: string[];
}

interface RateRow { id: number; work_type: string; roll_type: string; coating: string | null; min_rate: string; std_rate: string }
const pf = (v: string | number | null | undefined) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function ask(prompt: string): Promise<QuoteSpec> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("The AI key is not set (ANTHROPIC_API_KEY in .env.local).");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(String(MODEL)) ? "disabled" : "between_tools" }, max_tokens: 3000, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(90_000),
  });
  if (!r.ok) throw new Error(`The AI service answered ${r.status}. Try again in a minute.`);
  const j = (await r.json()) as { content?: { text?: string }[] };
  const t = (j.content ?? []).map((c) => c.text ?? "").join("");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The AI did not return a quotation. Say it again in a bit more detail.");
  const o = JSON.parse(t.slice(a, b + 1)) as QuoteSpec;
  o.lines = Array.isArray(o.lines) ? o.lines : [];
  o.notes = Array.isArray(o.notes) ? o.notes : [];
  return o;
}

const SCHEMA = `{"company":string,"city":string|null,"state":string|null,"attn":string|null,"date":"YYYY-MM-DD"|null,"series":string|null,"number":number|null,"unit":"ghaziabad"|"ahmedabad"|null,"gst":number|null,
 "validity":string|null,"delivery":string|null,"rate":string|null,"payment":string|null,"extra":string|null,"show_total":boolean|null,"sales":string|null,"mfg":string[]|null,
 "lines":[{"work":"Recoating"|"Grinding"|"Repair"|"New roll"|"Other","roller":string|null,"display":string|null,"coating":string|null,"dia":number|null,"fl":number|null,"qty":number,"rate":number|"min"|"std"|null,"price":number|null,"description":string|null}],
 "notes":[string]}`;

async function rateCardText(): Promise<{ rows: RateRow[]; text: string }> {
  const rows = await query<RateRow>("SELECT id, work_type, roll_type, coating, min_rate, std_rate FROM rate_card WHERE roll_type IS NOT NULL ORDER BY id");
  return { rows, text: rows.map((r) => `${r.work_type} | ${r.roll_type} | ${r.coating ?? ""} | min ${r.min_rate} / std ${r.std_rate}`).join("\n") };
}

const RULES = (card: string, today: string) => `You write quotation specs for Ashoka Rolls LLP (recoats, grinds, repairs and makes industrial rolls for paper mills).
Today is ${today}. Reply with ONE JSON object only, no other text, in exactly this shape:
${SCHEMA}
Rules:
- "company" is the client as the user wrote it (tidy capitals, keep their wording). "city"/"state" is the client's town and state if stated or obvious (Yamunanagar -> Haryana), else null.
- "attn" only if a person's name is given; never invent one. "date": a full date; "dated 21st" means the 21st of this month. null if not said.
- "number": the quotation number only if the user states it ("number 73" -> 73). "series": the middle code only if stated. Otherwise null.
- "unit": "ghaziabad" or "ahmedabad" only if the user says where it is made/quoted from, else null.
- One entry in "lines" per roll (quantity goes in "qty"). For each roll use the EXACT "roller" and "coating" names from the rate card below when one fits; "work" is Recoating, Grinding, Repair, New roll or Other.
- "display" is how the roller prints on the quotation, in natural order with the position first: "Top Size Press Roll", "Bottom Size Press Roll", "Wire Roll", "Press Top Roll - Plain". Keep the user's wording.
- "coating": the rate-card coating the user names ("ash rock" -> "Ash Rock"). If they name none and the roller has exactly one coating on the card use it; if it has several, leave null and add a note asking which.
- "dia" and "fl" are millimetres ("600 x 3180" is dia 600, face length 3180). "bottom same dimensions" copies the size.
- "rate" is Rs per sq cm: a number if the user gives one ("take 8 rs per sq cm"), "min" if they say minimum, otherwise "std". "price" is only for a fixed price each that the user states (or for New roll / Other lines). "description" is only for New roll / Other lines.
- Terms ("validity","delivery","rate","payment","extra") only if the user states them; copy their wording ("20 days from receipt of rollers" -> "20 Days from receipt of rollers"). Otherwise null. "gst": percent if stated else null.
- "mfg": the "Manufacturing & Design Concept" points of a new roll (for example ["Manufactured with M.S. Pipe","Fitted with EN-8 Journals","Fitted with C.I. Gudgeons","Dynamically Balancing As Required"]), one string per point, ONLY when the user or the file gives them; else null. Never repeat these points inside a line's "description".
- A line's "description" for New roll / Other lines is what prints under Particulars: one short line per fact, separated by \n: the job title, then "Complete To Size : Ø250 mm x 1300 mm" when a size is given, then e.g. "Shell Thickness : 16 mm", "Hardness : 90° Shore A". Always keep the roller size in "dia" and "fl" too.
- "show_total": true only if the user asks for a total, else null. "sales": the sales person named (P.R. Sinha, Manoj Gupta...), else null.
- "notes": ONLY real doubts the user must settle (which coating when the card has several, a missing size or price, an unclear company). Never mention terms, GST, validity or payment (the system fills the usual wording), never restate what the user said, never ask for confirmation of things stated clearly. Usually the list is empty.
- Each line may also carry roll details: "od" (pipe outer dia, mm), "thk" (pipe wall thickness, mm), "bearing_no", "bearing_centre" (mm). Keep the ones already in the current spec. Set one only when the user gives the figure, for the roll(s) they name (all rolls if they say "all" or name none). If they ask to add or change one of these but give no figure, do NOT invent it: leave it as it is and add a note asking for the figure for each roll.
RATE CARD (work | roller | coating | min / std rate per sq cm):
${card}`;

export async function specFromWords(text: string): Promise<QuoteSpec> {
  const { text: card } = await rateCardText();
  return ask(`${RULES(card, iso(new Date()))}\n\nUSER'S REQUEST:\n${text.slice(0, 4000)}`);
}

export async function amendSpec(current: QuoteSpec, instruction: string): Promise<QuoteSpec> {
  const { text: card } = await rateCardText();
  return ask(`${RULES(card, iso(new Date()))}\n\nHere is the quotation as it stands (JSON):\n${JSON.stringify(current)}\n\nThe user now asks for a change. Return the WHOLE updated spec, changing only what they ask and keeping everything else exactly as it is (keep "number" and "series" as they are unless told to change them).\nCHANGE REQUESTED:\n${instruction.slice(0, 2000)}`);
}

const STOP = new Set(["ltd", "limited", "pvt", "private", "llp", "the", "and", "co", "company", "india", "indian", "of", "m", "s"]);
const toks = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, (m) => " " + m.slice(1, -1) + " ").split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

/** two words one or two letters apart (a typo): same length-ish and at most 2 edits */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || b.length < 6) return false;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length] <= 2;
}
const EXTRA = new Set(["paper", "papers", "mill", "mills", "ltd", "limited", "pvt", "private", "llp", "co", "company", "india", "the", "and", "industries", "industry", "pulp", "board", "boards", "p", "ms"]);
/** "S. R." and "S R" are one word "sr". */
function nameWords(s: string): string[] {
  const t = s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), out: string[] = [];
  t.forEach((w, i) => { if (w.length === 1 && i > 0 && t[i - 1].length === 1) out[out.length - 1] += w; else out.push(w); });
  return out;
}
/** "S R Mittal" is "S R Mittal Paper Mills Ltd": every word typed is in the saved name, which only adds words like Paper, Mills, Ltd. Only when exactly one company fits. */
async function shortNameOf(name: string): Promise<number | null> {
  const typed = nameWords(name), core = typed.filter((w) => !EXTRA.has(w));
  if (core.join("").length < 5) return null;
  const longest = [...core].sort((a, b) => b.length - a.length)[0];
  const cands = await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden AND NOT not_a_company AND name ILIKE $1 LIMIT 200", [`%${longest}%`]);
  const hits = cands.filter((c) => { const have = nameWords(c.name); return typed.every((w) => have.includes(w)) && have.every((w) => typed.includes(w) || EXTRA.has(w)); });
  return hits.length === 1 ? hits[0].id : null;
}

export async function resolveClient(name: string): Promise<{ id: number; created: boolean }> {
  const ex = await one<{ id: number }>("SELECT id FROM clients WHERE NOT hidden AND (lower(name)=lower($1) OR id IN (SELECT client_id FROM client_aliases WHERE lower(alias)=lower($1))) ORDER BY in_tally DESC LIMIT 1", [name]);
  if (ex) return { id: ex.id, created: false };
  const short = await shortNameOf(name);
  if (short) return { id: short, created: false };
  const want = toks(name);
  if (want.length) {
    const cands = await query<{ id: number; name: string; in_tally: boolean; alias: string | null }>(
      `SELECT c.id, c.name, c.in_tally, a.alias FROM clients c LEFT JOIN client_aliases a ON a.client_id=c.id
       WHERE NOT c.hidden AND NOT c.not_a_company AND (c.name ILIKE $1 OR a.alias ILIKE $1) LIMIT 60`, [`%${want[0]}%`]);
    let best: { id: number; s: number } | null = null;
    for (const c of cands) {
      for (const label of [c.name, c.alias ?? ""]) {
        const have = new Set(toks(label)); if (!have.size) continue;
        const ck = (x: string) => x.replace(/c/g, "k"); // Kraft / Craft: the same word, spelt either way
        const hit = want.filter((w) => have.has(w) || (w.length >= 6 && [...have].some((h) => near(w, h))) || (w.length >= 4 && [...have].some((h) => ck(h) === ck(w)))).length; // a typo ("industreis") still counts
        const subset = want.length >= 2 && hit === want.length; // every word typed is in the company's name ("Ballarpur Industries" in "BILT ... (Ballarpur Industries)")
        const sc = Math.max(hit / Math.max(want.length, have.size), subset ? 0.8 : 0) + (c.in_tally ? 0.05 : 0);
        if (!best || sc > best.s) best = { id: c.id, s: sc };
      }
    }
    if (best && best.s >= 0.6) return { id: best.id, created: false };
  }
  const r = await one<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok) VALUES ($1,'New Prospect','Domestic',true) RETURNING id", [name]);
  return { id: r!.id, created: true };
}

export interface Need { q: string; options?: string[] }

/** What must be known before a quotation can be made. Anything returned here is asked back, not guessed. */
export async function needsOf(spec: QuoteSpec): Promise<Need[]> {
  const { rows } = await rateCardText();
  const out: Need[] = [];
  const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!spec.company?.trim()) out.push({ q: "Which company is this quotation for?" });
  if (!spec.lines.length) out.push({ q: "What is it for? Tell me the rollers, the size and the coating." });
  spec.lines.forEach((l, i) => {
    const name = (l.display || l.roller || "roll").trim();
    const label = `Roll ${i + 1} (${name})`;
    if (l.work === "Recoating" || l.work === "Grinding") {
      if (!l.price && (!l.dia || !l.fl)) out.push({ q: `${label}: what size? Diameter x face length in mm.` });
      const cands = rows.filter((r) => norm(r.roll_type) === norm(l.roller) && r.work_type === l.work);
      const coats = [...new Set(cands.map((c) => c.coating).filter((c): c is string => !!c && c !== "NA"))];
      const named = coats.find((c) => norm(c) === norm(l.coating));
      if (l.work === "Recoating" && coats.length > 1 && !named && !l.price) out.push({ q: `${label}: which coating?`, options: coats });
      if (!cands.length && typeof l.rate !== "number" && !l.price) out.push({ q: `${label}: this roller is not on your rate card. What is the price each (or the rate per sq cm)?` });
    } else if (!l.price) {
      out.push({ q: `${label}: what is the price each?` });
    }
  });
  return out;
}

interface Built { lines: { description: string; qty: number; unit_price: number; costing: unknown; roll: SpecLine }[]; notes: string[] }

function buildLines(spec: QuoteSpec, rows: RateRow[]): Built {
  const notes: string[] = [...spec.notes];
  const out: Built["lines"] = [];
  const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  spec.lines.forEach((l, i) => {
    const n = i + 1;
    const qty = Math.max(1, Math.round(Number(l.qty) || 1));
    const name = (l.display || l.roller || "roll").trim();
    if ((l.work === "Recoating" || l.work === "Grinding") && l.dia && l.fl) {
      const cands = rows.filter((r) => norm(r.roll_type) === norm(l.roller) && r.work_type === l.work);
      const hit = cands.find((r) => norm(r.coating) === norm(l.coating)) ?? (cands.length === 1 ? cands[0] : undefined);
      let rate = typeof l.rate === "number" ? l.rate : null;
      if (rate === null) {
        const pick = hit ?? cands[0];
        if (pick) rate = pf(l.rate === "min" ? pick.min_rate : pick.std_rate);
        if (!hit && cands.length > 1) notes.push(`Line ${n}: ${l.roller} has more than one coating on your rate card, and I used ${pick?.coating ?? "the first"}. Change it if wrong.`);
      }
      if (rate === null && l.price) {
        out.push({ description: l.description || `${l.work === "Grinding" ? "Grinding" : "Re-Coating"} of ${name}${l.coating ? " With " + l.coating + " Coating" : ""}\nComplete to Size : Dia ${l.dia} X ${l.fl} mm FL.`, qty, unit_price: l.price, costing: { mode: "custom", direct: l.price }, roll: l });
        return;
      }
      if (rate === null) { notes.push(`Line ${n}: no rate found for ${name}. Type the rate or a price.`); rate = 0; }
      const price = Math.round((l.dia * l.fl * rate) / 100);
      const coat = hit?.coating && hit.coating !== "NA" ? hit.coating : l.coating;
      const desc = l.description || `${l.work === "Grinding" ? "Grinding" : "Re-Coating"} of ${name}${coat ? " With " + coat + " Coating" : ""}\nComplete to Size : Dia ${l.dia} X ${l.fl} mm FL.`;
      out.push({ description: desc, qty, unit_price: price, costing: { mode: "coating", work: l.work, dia: l.dia, fl: l.fl, rate, rateId: hit ? String(hit.id) : "", amount: price }, roll: { ...l, coating: coat ?? null } });
      return;
    }
    if (l.price) {
      let d = l.description || name;
      // the roller size always prints: if the typed description does not already carry it, it is added under the title
      if (l.dia && l.fl && !/(complete\s+to\s+size|\d{2,4}\s*(mm)?\s*[xX×]\s*\d{3,5})/i.test(d)) { const [first, ...rest] = d.split("\n"); d = [first, `Complete To Size : Ø${l.dia} mm x ${l.fl} mm`, ...rest].join("\n"); }
      out.push({ description: d, qty, unit_price: l.price, costing: { mode: "custom", direct: l.price }, roll: l });
      return;
    }
    notes.push(`Line ${n} (${name}) is missing ${l.dia && l.fl ? "a rate or price" : "a size"}, so it is left at ₹0. Tell me and I will fix it.`);
    out.push({ description: l.description || `${l.work === "Grinding" ? "Grinding" : "Re-Coating"} of ${name}`, qty, unit_price: 0, costing: { mode: "custom", direct: 0 }, roll: l });
  });
  return { lines: out, notes };
}

/** Points the quotation file carries beyond its lines: the Mfg & Design Concept list, and who signs it (name and phone from the app's own people). */
async function applyExtras(id: number, spec: QuoteSpec): Promise<void> {
  if (Array.isArray(spec.mfg)) await run("UPDATE quotes SET mfg=$2::jsonb WHERE id=$1", [id, JSON.stringify(spec.mfg.map((x) => String(x).trim()).filter(Boolean))]);
  if (spec.sales) {
    const key = spec.sales.toLowerCase().replace(/[^a-z]/g, "");
    const u = key.length >= 4 ? await one<{ name: string; phone: string | null }>("SELECT name, phone FROM app_users WHERE regexp_replace(lower(name),'[^a-z]','','g') = $1 AND active IS NOT FALSE LIMIT 1", [key]).catch(() => null) : null;
    if (u) await run("UPDATE quotes SET sales_name=$2, sales_phone=$3 WHERE id=$1", [id, u.name, u.phone]);
  }
}

async function termsFor(spec: QuoteSpec, recoat: boolean, unitName: string) {
  const place = /ghaziabad/i.test(unitName) ? "Ghaziabad" : /kheda|ahmedabad/i.test(unitName) ? "Ahmedabad" : "";
  return {
    validity: spec.validity || "15 Days.",
    delivery: spec.delivery || (recoat ? "At earliest" : "10-12 Weeks."),
    rate_terms: spec.rate || (place ? `Ex- Our Works, ${place} and Taxes, Packing & Freight Extra.` : "Ex- Our Works, Taxes, Packing & Freight Extra."),
    payment_terms: spec.payment || (recoat ? "100% against P.I." : "50% advance & balance against P.I."),
    extra_terms: spec.extra || null,
  };
}

const fyOf = (d: Date) => { const y = d.getFullYear(); const st = d.getMonth() >= 3 ? y : y - 1; return { label: `${String(st % 100).padStart(2, "0")}-${String((st + 1) % 100).padStart(2, "0")}`, long: `${st}-${String((st + 1) % 100).padStart(2, "0")}` }; };

const roleTok = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w && !["roll", "rolls", "and"].includes(w)).sort().join(" ");

/** The open enquiry of this company in the last three weeks that is about these rollers, or a new "verbal" one made on the spot. */
async function enquiryFor(clientId: number, spec: QuoteSpec, when: Date, rollsText: string, userId: number | null): Promise<number> {
  const opens = await query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND status='open' AND duplicate_of IS NULL AND stage IN ('enquiry','quoted','revised') AND enquiry_date >= current_date - 21 ORDER BY enquiry_date DESC, id DESC LIMIT 8", [clientId]);
  const want = new Set(spec.lines.map((l) => roleTok(l.roller ?? l.display)));
  let best: { id: number; score: number } | null = null;
  for (const o of opens) {
    const rolls = await query<{ roll_type: string | null }>("SELECT roll_type FROM enquiry_rolls WHERE enquiry_id=$1", [o.id]);
    const hit = rolls.filter((r) => want.has(roleTok(r.roll_type))).length;
    const sc = hit + (rolls.length === 0 ? 0.5 : 0);
    if (sc > 0 && (!best || sc > best.score)) best = { id: o.id, score: sc };
  }
  if (best) return best.id;
  const recoat = spec.lines.every((l) => l.work !== "New roll");
  const type = recoat ? "jobwork" : "new_roll";
  const fy = fyOf(when);
  const prefix = `${type === "new_roll" ? "NR" : "JW"}-${fy.label}/`;
  const cnt = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE ref LIKE $1", [prefix + "%"]);
  const cnt2 = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy.long}/%`]);
  const mgr = await one<{ m: number | null }>("SELECT sales_manager_id AS m FROM enquiries WHERE client_id=$1 AND sales_manager_id IS NOT NULL AND duplicate_of IS NULL ORDER BY enquiry_date DESC, id DESC LIMIT 1", [clientId]);
  const subject = `Quotation: ${rollsText}`.slice(0, 300);
  const e = await one<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, client_ref)
     VALUES ($1,$2,$3,$4::date,$5,'Verbal (told to sales manager)',$6,$7,$8,'enquiry','open',$9) RETURNING id`,
    [`AR/ENQ/${fy.long}/${String((cnt2?.n ?? 0) + 1).padStart(4, "0")}`, `${prefix}${String((cnt?.n ?? 0) + 1).padStart(4, "0")}`, clientId, iso(when), when.toISOString(), type, subject, mgr?.m ?? null, refLabel(subject)]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Enquiry made from a typed quotation request',$3)", [e!.id, userId, subject.slice(0, 120)]);
  return e!.id;
}

/** Puts the quotation's rollers on the enquiry: fills in sizes and coating that were missing, adds rollers it did not have, and returns the roll id for each line. */
async function syncRolls(enquiryId: number, lines: Built["lines"]): Promise<(number | null)[]> {
  const have = await query<{ id: number; roll_type: string | null }>("SELECT id, roll_type FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [enquiryId]);
  const used = new Set<number>();
  let ln = have.length;
  const ids: (number | null)[] = [];
  for (const l of lines) {
    const key = roleTok(l.roll.roller ?? l.roll.display);
    const m = have.find((r) => !used.has(r.id) && roleTok(r.roll_type) === key);
    if (m) {
      used.add(m.id); ids.push(m.id);
      await run("UPDATE enquiry_rolls SET dia=COALESCE(dia,$2), fl=COALESCE(fl,$3), our_coating=COALESCE(our_coating,$4) WHERE id=$1", [m.id, l.roll.dia, l.roll.fl, l.roll.coating]);
    } else {
      const rr = await one<{ id: number }>("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, our_coating, qty, dia, fl) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [enquiryId, ++ln, l.roll.roller ?? l.roll.display, l.roll.coating, l.qty, l.roll.dia, l.roll.fl]);
      ids.push(rr!.id);
    }
  }
  return ids;
}

export interface Made { id: number; notes: string[]; created: boolean }

/** Builds the quotation from the spec: finds or creates the company and enquiry, numbers it, prices the lines, saves it as a draft. */
export async function makeQuote(spec: QuoteSpec, userId: number | null, forEnquiryId?: number | null): Promise<Made> {
  if (!spec.company?.trim()) throw new Error("Say which company the quotation is for.");
  if (!spec.lines.length) throw new Error("Say what the quotation is for (the rollers, sizes and coating).");
  const { rows } = await rateCardText();
  // made for an enquiry that is already open on screen: its own company is used, whatever name the file carries
  const forEnq = forEnquiryId ? await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [forEnquiryId]) : null;
  const { id: clientId, created } = forEnq ? { id: forEnq.client_id, created: false } : await resolveClient(spec.company.trim());
  const when = spec.date && /^\d{4}-\d{2}-\d{2}$/.test(spec.date) ? new Date(spec.date + "T09:00:00") : new Date();
  const built = buildLines(spec, rows);
  const notes = [...built.notes];
  if (created) notes.push(`"${spec.company}" was not in your companies, so I added it as a lead. If it is the same as an existing company, merge them on the company page.`);

  const client = await one<{ name: string; client_code: string | null; city: string | null; state: string | null; address: string | null }>("SELECT name, client_code, city, state, address FROM clients WHERE id=$1", [clientId]);
  if (spec.city && !client?.city) await run("UPDATE clients SET city=$2, state=COALESCE(state,$3) WHERE id=$1", [clientId, spec.city, spec.state]);
  const units = await query<{ id: number; name: string }>("SELECT id, name FROM units ORDER BY id");
  let unitId: number | null = spec.unit ? units.find((u) => new RegExp(spec.unit === "ghaziabad" ? "ghaziabad|up\\b" : "kheda|ahmedabad|gujarat", "i").test(u.name))?.id ?? null : null;
  if (!unitId) {
    const lastUnit = await one<{ unit_id: number | null }>("SELECT q.unit_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND q.unit_id IS NOT NULL ORDER BY q.quote_date DESC, q.id DESC LIMIT 1", [clientId]);
    unitId = suggestUnit(units, { ...client, address: [client?.address, spec.city, spec.state, spec.company].filter(Boolean).join(" ") }, lastUnit?.unit_id ?? null).id;
  }
  const unitName = units.find((u) => u.id === unitId)?.name ?? "";
  const recoat = spec.lines.every((l) => l.work !== "New roll");
  const t = await termsFor(spec, recoat, unitName);

  const fy = financialYear(when);
  const prefix = spec.series ? `ARLLP/${spec.series.replace(/[^A-Za-z]/g, "").toUpperCase()}/${fy}/M` : await suggestQuotePrefix(client?.name ?? spec.company, client?.client_code ?? null, when, clientId);
  const seq = spec.number && spec.number > 0 ? Math.round(spec.number) : await nextQuoteNumber(when, prefix);
  const quoteNo = fmtQuoteNoQ(prefix, seq);
  const clash = await one<{ id: number; name: string }>("SELECT q.id, c.name FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE lower(regexp_replace(q.quote_no, '-q$', '', 'i'))=lower($1) LIMIT 1", [noBase(quoteNo)]);
  if (clash) notes.push(`${quoteNo} is already used by a quotation to ${clash.name}. Change the number if that is a mistake.`);

  const rollsText = built.lines.map((l) => `${l.roll.display || l.roll.roller || "roll"}${l.roll.coating ? " " + l.roll.coating : ""}`).join(", ");
  const enquiryId = forEnquiryId && forEnq ? forEnquiryId : await enquiryFor(clientId, spec, when, rollsText, userId);
  const rollIds = await syncRolls(enquiryId, built.lines);

  const subtotal = built.lines.reduce((a, l) => a + l.unit_price * l.qty, 0);
  const place = spec.city ? `${spec.city} – (${spec.state ?? ""})`.replace(" – ()", "") : placeOf((await listAddresses(clientId))[0]);
  const billTo = client && spec.company.trim().toLowerCase() !== client.name.toLowerCase() ? spec.company.trim() : null;
  const q = await one<{ id: number }>(
    `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, unit_id, attn, salutation, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, extra_terms, created_by, bill_to_name, bill_to_place, show_total, spec, ai_notes)
     VALUES ($1,$2,0,$3::date,$4,$5,'Dear Sir,','draft',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
    [quoteNo, enquiryId, iso(when), unitId, spec.attn, subtotal, spec.gst ?? 18, t.validity, t.delivery, t.rate_terms, t.payment_terms, t.extra_terms, userId, billTo, place, !!spec.show_total, JSON.stringify(spec), notes.length ? notes.join("\n") : null]);
  await applyExtras(q!.id, spec);
  let i = 0;
  for (const l of built.lines) {
    await run("INSERT INTO quote_lines (quote_id,line_no,roll_id,description,qty,unit_price,costing) VALUES ($1,$2,$3,$4,$5,$6,$7)", [q!.id, i + 1, rollIds[i], l.description, l.qty, l.unit_price, JSON.stringify(l.costing)]);
    i++;
  }
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Quote created from a typed request',$3)", [enquiryId, userId, `${quoteNo} · ₹${inr(subtotal)} before GST`]);
  return { id: q!.id, notes, created };
}

/** The spec of a quotation as it stands: the stored one if the AI made it, else rebuilt from its saved fields. */
export async function specOfQuote(id: number): Promise<QuoteSpec | null> {
  const q = await one<{ spec: QuoteSpec | null; quote_no: string; quote_date: string; attn: string | null; gst_pct: number; validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; extra_terms: string | null; show_total: boolean; name: string; unit_name: string | null; place: string | null }>(
    `SELECT q.spec, q.quote_no, q.quote_date::text AS quote_date, q.attn, q.gst_pct::float8 AS gst_pct, q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms, q.show_total,
            COALESCE(NULLIF(q.bill_to_name,''), c.name) AS name, u.name AS unit_name, q.bill_to_place AS place
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN units u ON u.id=q.unit_id WHERE q.id=$1`, [id]);
  if (!q) return null;
  const lines = await query<{ description: string; qty: number; unit_price: number }>("SELECT description, qty, unit_price::float8 AS unit_price FROM quote_lines WHERE quote_id=$1 ORDER BY line_no", [id]);
  const m = q.quote_no.match(/^ARLLP\/([^/]+)\/[^/]+\/M(\d+)(?:-Q)?$/);
  const base: QuoteSpec = q.spec ?? {
    company: q.name, city: null, state: null, attn: q.attn, date: q.quote_date, series: m?.[1] ?? null, number: m ? parseInt(m[2], 10) : null, unit: null, gst: q.gst_pct,
    validity: q.validity, delivery: q.delivery, rate: q.rate_terms, payment: q.payment_terms, extra: q.extra_terms, show_total: q.show_total,
    lines: lines.map((l) => ({ work: "Other" as const, roller: null, display: null, coating: null, dia: null, fl: null, qty: l.qty, rate: null, price: l.unit_price, description: l.description })), notes: [],
  };
  base.unit = /ghaziabad/i.test(q.unit_name ?? "") ? "ghaziabad" : /kheda|ahmedabad/i.test(q.unit_name ?? "") ? "ahmedabad" : base.unit;
  base.validity = q.validity; base.delivery = q.delivery; base.rate = q.rate_terms; base.payment = q.payment_terms; base.extra = q.extra_terms; base.show_total = q.show_total; base.attn = q.attn; base.gst = q.gst_pct;
  base.date = q.quote_date; base.notes = [];
  return base;
}

/** Applies a changed spec to the same quotation (same number). A quotation that was already approved goes back to draft so the MD sees the change. */
export async function updateQuote(id: number, spec: QuoteSpec): Promise<Made> {
  const cur = await one<{ status: string; enquiry_id: number; quote_no: string; client_id: number }>("SELECT q.status, q.enquiry_id, q.quote_no, e.client_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE q.id=$1", [id]);
  if (!cur) throw new Error("Quotation not found.");
  if (cur.status === "sent") throw new Error("This quotation was already sent. Use New revision to change it.");
  const { rows } = await rateCardText();
  const built = buildLines(spec, rows);
  const notes = [...built.notes];
  const units = await query<{ id: number; name: string }>("SELECT id, name FROM units ORDER BY id");
  const unitId = spec.unit ? units.find((u) => new RegExp(spec.unit === "ghaziabad" ? "ghaziabad|up\\b" : "kheda|ahmedabad|gujarat", "i").test(u.name))?.id ?? null : null;
  const unitName = units.find((u) => u.id === unitId)?.name ?? "";
  const recoat = spec.lines.every((l) => l.work !== "New roll");
  const t = await termsFor({ ...spec, rate: spec.rate }, recoat, unitName);
  const subtotal = built.lines.reduce((a, l) => a + l.unit_price * l.qty, 0);
  const place = spec.city ? `${spec.city} – (${spec.state ?? ""})`.replace(" – ()", "") : null;
  const wasApproved = cur.status === "approved" || cur.status === "with_manager" || cur.status === "pending_approval";
  if (wasApproved) notes.push("This was changed after it went for approval. Get the MD's OK again.");
  const date = spec.date && /^\d{4}-\d{2}-\d{2}$/.test(spec.date) ? spec.date : null;
  await run(
    `UPDATE quotes SET attn=$2, subtotal=$3, gst_pct=$4, validity=$5, delivery=$6, rate_terms=$7, payment_terms=$8, extra_terms=$9, show_total=$10, spec=$11, ai_notes=$12,
       unit_id=COALESCE($13, unit_id), quote_date=COALESCE($14::date, quote_date), bill_to_place=COALESCE($15, bill_to_place),
       editor=NULL,
       status=CASE WHEN status IN ('approved','with_manager','pending_approval') THEN 'draft' ELSE status END,
       approved_at=CASE WHEN status IN ('approved','with_manager','pending_approval') THEN NULL ELSE approved_at END,
       approved_by=CASE WHEN status IN ('approved','with_manager','pending_approval') THEN NULL ELSE approved_by END WHERE id=$1`,
    [id, spec.attn, subtotal, spec.gst ?? 18, t.validity, t.delivery, t.rate_terms, t.payment_terms, t.extra_terms, !!spec.show_total, JSON.stringify(spec), notes.length ? notes.join("\n") : null, unitId, date, place]);
  await applyExtras(id, spec);
  await run("DELETE FROM quote_lines WHERE quote_id=$1", [id]);
  let i = 0;
  for (const l of built.lines) { await run("INSERT INTO quote_lines (quote_id,line_no,description,qty,unit_price,costing) VALUES ($1,$2,$3,$4,$5,$6)", [id, ++i, l.description, l.qty, l.unit_price, JSON.stringify(l.costing)]); }
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quote changed from a typed request',$2)", [cur.enquiry_id, cur.quote_no]);
  return { id, notes, created: false };
}
