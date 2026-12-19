// What an enquiry is worth, in the best way the records allow: the quotation, else the PO, else roll sizes x the rate card, else a typical order.
// "exact" values (quotation / PO) are kept apart from estimates everywhere they are added up.
import { query } from "./db";
import { cached } from "./cache";
import { estimate, type How } from "./estimate";
import type { ERow } from "./rows";

export interface Bench { jobwork: number; newroll: number }

export const benchValues = () => cached("bench", 300_000, async (): Promise<Bench> => {
  const cfg = await query<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key IN ('est_jobwork','est_newroll')");
  const g = (k: string, d: number) => { const v = parseFloat(cfg.find((x) => x.key === k)?.value ?? ""); return Number.isFinite(v) && v > 0 ? v : d; };
  return { jobwork: g("est_jobwork", 34565), newroll: g("est_newroll", 345750) };
});

export function rowValue(r: ERow, b: Bench): { v: number; how: How } {
  const quoted = r.quote?.value || r.quote?.sub || r.qv || null;
  return estimate({
    id: r.id, type: r.typ, status: r.status, stage: r.stage, enquiry_date: r.d, jobwork_types: r.jw, quoted, po: r.po?.value ?? null, has_quote: r.has_quote,
    rolls: r.rolls_all.map((x) => ({ dia: x.dia, fl: x.fl, qty: x.qty, coating: x.coating, roll_type: x.type })),
  }, b);
}

export interface Sum { n: number; v: number; exact: number; est: number }
export function sumValue(list: ERow[], b: Bench): Sum {
  const s: Sum = { n: list.length, v: 0, exact: 0, est: 0 };
  for (const r of list) { const x = rowValue(r, b); s.v += x.v; if (x.how === "quote" || x.how === "po") s.exact += x.v; else s.est += x.v; }
  return s;
}
