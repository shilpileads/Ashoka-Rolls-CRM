// Approximate rupee value of enquiries that were never priced, using Mohit's rules (1234.xlsx + job-work rate card):
//   job work   : Dia (mm) x FL (mm) x Rate (Rs/sq cm) / 100, per roll, x qty   (rate from the rate card, grinding by dia band)
//   new roll   : needs drawing data we mostly do not have -> typical new-roll price from history
//   no sizes   : typical order value of that kind of work from history
// Everything here is an estimate and is labelled as such on screen.
import { query } from "./db";
import { cached, keyOf } from "./cache";
import { ctx, type Filters } from "./dashboardData";

const DEFAULTS = { est_jobwork: 34565, est_newroll: 345750 }; // history medians: PO value (job work), quoted value (new roll)

interface RollJson { dia: number | null; fl: number | null; qty: number | null; coating: string | null; roll_type: string | null }
interface Row {
  id: number; type: string; status: string; stage: string; enquiry_date: string | null; jobwork_types: string | null;
  quoted: number | null; po: number | null; has_quote: boolean; rolls: RollJson[] | null;
}

/** Rs per sq cm for recoating, picked from the rate card by what the coating / roll text says. */
function recoatRate(text: string): number {
  const t = text.toLowerCase();
  if (/ceramic/.test(t)) return 22;
  if (/\bpu\b|polyurethane/.test(t)) return 30;
  if (/bdr|press/.test(t)) return 12;
  if (/felt|screen|nite/.test(t)) return 1.5;
  if (/black|breast|wire return|drive/.test(t)) return 2.5;
  return 8; // most common standard rate on the card
}
function grindRate(dia: number): number {
  return dia >= 1000 ? 0.9 : dia >= 500 ? 0.6 : 0.5;
}

export type How = "quote" | "po" | "sizes" | "typical";
export function estimate(r: Row, bench: { jobwork: number; newroll: number }): { v: number; how: How } {
  if (r.quoted && r.quoted > 0) return { v: r.quoted, how: "quote" };
  if (r.po && r.po > 0) return { v: r.po, how: "po" };
  const rolls = (r.rolls ?? []).filter((x) => x && Number(x.dia) > 0 && Number(x.fl) > 0);
  if (r.type === "jobwork" && rolls.length) {
    const kinds = (r.jobwork_types ?? "").toLowerCase();
    const grind = /grind/.test(kinds), recoat = /recoat/.test(kinds) || !kinds;
    let sum = 0;
    for (const x of rolls) {
      const dia = Number(x.dia), fl = Number(x.fl), q = Math.max(1, Number(x.qty) || 1);
      const rate = (recoat ? recoatRate(`${x.coating ?? ""} ${x.roll_type ?? ""}`) : 0) + (grind ? grindRate(dia) : 0);
      sum += ((dia * fl * rate) / 100) * q;
    }
    if (sum > 0) return { v: sum, how: "sizes" };
  }
  if (r.type === "new_roll") {
    const qty = (r.rolls ?? []).reduce((a, x) => a + Math.max(1, Number(x?.qty) || 1), 0) || 1;
    return { v: bench.newroll * Math.min(qty, 6), how: "typical" };
  }
  return { v: bench.jobwork, how: "typical" };
}

export interface Bucket { n: number; value: number; exact: number; est: number }
const empty = (): Bucket => ({ n: 0, value: 0, exact: 0, est: 0 });
const add = (b: Bucket, v: number, how: How) => { b.n++; b.value += v; if (how === "quote" || how === "po") b.exact++; else b.est++; };

async function _atStake(f: Filters) {
  const cfg = await query<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'est_%'");
  const get = (k: keyof typeof DEFAULTS) => parseFloat(cfg.find((c) => c.key === k)?.value ?? "") || DEFAULTS[k];
  const bench = { jobwork: get("est_jobwork"), newroll: get("est_newroll") };

  const c = ctx(f);
  const rows = await query<Row>(
    `SELECT e.id, e.enquiry_type AS type, e.status, e.stage, e.enquiry_date::text, e.jobwork_types,
            (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
              WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))::float8 AS quoted,
            (SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id)::float8 AS po,
            EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AS has_quote,
            (SELECT json_agg(json_build_object('dia', r.dia::float8, 'fl', r.fl::float8, 'qty', r.qty, 'coating', r.coating, 'roll_type', r.roll_type))
               FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AS rolls
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     ${c.where(...c.range("e.enquiry_date"))}`, c.p);

  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90);
  const out = { notQuotedRecent: empty(), notQuotedOld: empty(), awaitingPO: empty(), lost: empty(), won: empty() };
  for (const r of rows) {
    const e = estimate(r, bench);
    if (r.status === "lost") add(out.lost, e.v, e.how);
    else if (r.status === "won") add(out.won, e.v, e.how);
    else if (!r.has_quote) {
      const recent = r.enquiry_date ? new Date(r.enquiry_date) >= cutoff : false;
      add(recent ? out.notQuotedRecent : out.notQuotedOld, e.v, e.how);
    } else add(out.awaitingPO, e.v, e.how);
  }
  return { ...out, bench };
}
export const valueAtStake = (...a: Parameters<typeof _atStake>): ReturnType<typeof _atStake> =>
  cached("atStake:" + keyOf(a), 600_000, () => _atStake(...a));

/** ₹ in lakh / crore, the way the team reads numbers. */
export const inrShort = (v: number) =>
  v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : `₹${Math.round(v).toLocaleString("en-IN")}`;
