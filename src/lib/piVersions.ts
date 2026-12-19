// One PI = one number on one enquiry. Its revisions are versions of that PI: shown as one entry, with what changed, like quotations.
import { query } from "./db";
import { rateChanges } from "./rateChange";

/** SQL for "which PI is this row": for counting each PI once. A "number" without a digit ("DATE", blank) is not a number. */
export const piKeySql = (p: string) => `(${p}.enquiry_id, CASE WHEN ${p}.pi_no ~ '[0-9]' THEN lower(trim(${p}.pi_no)) ELSE '#' || ${p}.id END)`;
export const piKey = (r: { id: number; enquiry_id: number; pi_no: string | null }) => `${r.enquiry_id}|${r.pi_no && /\d/.test(r.pi_no) ? r.pi_no.trim().toLowerCase() : `#${r.id}`}`;

export interface PiChange { what: string; before: string; now: string }

const rs = (v: number | null) => (v == null ? "—" : "₹" + Math.round(v).toLocaleString("en-IN"));
const first = (d: string) => (d.split("\n")[0] ?? "").replace(/\s+/g, " ").trim();

/** What is different between two versions: the items (text, quantity, rate), the total and the advance asked. */
export async function piDiff(prevId: number, curId: number): Promise<PiChange[]> {
  const lines = (id: number) => query<{ description: string; qty: number; rate: number }>("SELECT description, qty::float8 AS qty, rate::float8 AS rate FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [id]);
  const head = await query<{ id: number; amount: number | null; advance_due: number | null; gst_pct: number; currency: string }>("SELECT id, amount::float8 AS amount, advance_due::float8 AS advance_due, gst_pct::float8 AS gst_pct, currency FROM proforma_invoices WHERE id = ANY($1::int[])", [[prevId, curId]]);
  const a = head.find((x) => x.id === prevId), b = head.find((x) => x.id === curId);
  const [pl, nl] = [await lines(prevId), await lines(curId)];
  const out: PiChange[] = [];
  // an earlier version with no items recorded (an old import) cannot be compared item by item
  if (pl.length && nl.length) {
    const n = Math.min(pl.length, nl.length);
    for (let i = 0; i < n; i++) {
      if (first(pl[i].description) !== first(nl[i].description)) out.push({ what: `Item ${i + 1}`, before: first(pl[i].description), now: first(nl[i].description) });
      if (pl[i].qty !== nl[i].qty) out.push({ what: `Item ${i + 1} quantity`, before: String(pl[i].qty), now: String(nl[i].qty) });
      for (const c of rateChanges(i + 1, pl[i], nl[i], a?.gst_pct ?? 18, b?.gst_pct ?? 18, (b?.currency ?? "INR") !== "INR")) out.push({ what: `Item ${c.line} ${c.what}`, before: c.before, now: c.now });
    }
    for (let i = n; i < nl.length; i++) out.push({ what: "Item added", before: "—", now: `${first(nl[i].description)} · ${nl[i].qty} × ${rs(nl[i].rate)}` });
    for (let i = n; i < pl.length; i++) out.push({ what: "Item removed", before: `${first(pl[i].description)} · ${pl[i].qty} × ${rs(pl[i].rate)}`, now: "—" });
  }
  if (Math.round(a?.amount ?? 0) !== Math.round(b?.amount ?? 0)) out.push({ what: "Total with GST", before: rs(a?.amount ?? null), now: rs(b?.amount ?? null) });
  if (Math.round(a?.advance_due ?? 0) !== Math.round(b?.advance_due ?? 0)) out.push({ what: "Advance asked", before: rs(a?.advance_due ?? null), now: rs(b?.advance_due ?? null) });
  return out;
}

/** The same in one line, for lists: "items 2 changed · total ₹3,19,013 → ₹44,392". */
export function piChangeNote(ch: PiChange[]): string {
  const items = [...new Set(ch.map((c) => /^Item (\d+)/.exec(c.what)?.[1]).filter(Boolean))];
  const added = ch.filter((c) => c.what === "Item added").length, removed = ch.filter((c) => c.what === "Item removed").length;
  const total = ch.find((c) => c.what === "Total with GST"), adv = ch.find((c) => c.what === "Advance asked");
  const parts = [
    items.length ? `item${items.length > 1 ? "s" : ""} ${items.join(", ")} changed` : "",
    added ? `${added} item${added > 1 ? "s" : ""} added` : "", removed ? `${removed} item${removed > 1 ? "s" : ""} removed` : "",
    total ? `total ${total.before} → ${total.now}` : "", adv ? `advance ${adv.before} → ${adv.now}` : "",
  ].filter(Boolean);
  return parts.join(" · ") || "no change in items or amounts";
}
