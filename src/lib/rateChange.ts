// When a re-coating price is changed, what really changed is the coating rate per sq cm (price = dia x face length x rate per sq cm / 100).
// A PI line stores only the price, so the rate per sq cm is worked back from the size printed on the line, and only when it comes out as a clean figure that rebuilds the price.

export const rupees = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");
const sq = (v: number) => "₹" + v.toFixed(2);

/** The coating rate per sq cm behind a line's price, or null when the line is not a coating line with a size, or the figure is not a clean rate. */
export function sqcmRate(desc: string, price: number): number | null {
  if (!/coat/i.test(desc) || !(price > 0)) return null;
  const m = /Dia\s*([\d.]+)\s*(?:mm)?\s*[xX×]\s*([\d.]+)/i.exec(desc);
  if (!m) return null;
  const area = (parseFloat(m[1]) * parseFloat(m[2])) / 100;
  if (!(area > 0)) return null;
  const r = Math.round((price / area) * 100) / 100;
  return r >= 0.5 && r <= 500 && Math.abs(area * r - price) <= 1 ? r : null;
}

export interface RateChange { line: number; what: string; before: string; now: string }

/** The rate facts of one line whose price changed: the rate per sq cm (when it can be worked out), the rate per roller without GST and with GST. */
export function rateChanges(i: number, a: { description: string; rate: number }, b: { description: string; rate: number }, gstBefore: number, gstNow: number, exp: boolean): RateChange[] {
  const out: RateChange[] = [];
  const ra = sqcmRate(a.description, a.rate), rb = sqcmRate(b.description, b.rate);
  if (ra != null && rb != null && ra !== rb) out.push({ line: i, what: "rate per sq cm", before: sq(ra), now: sq(rb) });
  if (Math.round(a.rate) !== Math.round(b.rate)) {
    out.push({ line: i, what: exp ? "rate per roller" : "rate per roller (without GST)", before: rupees(a.rate), now: rupees(b.rate) });
    if (!exp) out.push({ line: i, what: "rate per roller (with GST)", before: rupees(a.rate * (1 + gstBefore / 100)), now: rupees(b.rate * (1 + gstNow / 100)) });
  }
  return out;
}
