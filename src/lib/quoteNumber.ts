// Searching by quotation number: "067", "M067", "m 67" and "Q-099" mean one quotation number, with all its revisions.

/** The number inside a stored quotation number. Placeholders made for old mails (MAIL/..., UNNUMBERED...) are not quotation numbers. */
export function quoteParts(no: string | null | undefined): { short: string; letter: "M" | "Q" | ""; num: number; digits: string; fy: string } | null {
  const clean = String(no ?? "").replace(/\s*\(outside app.*$/i, "").trim();
  if (!clean || /^(MAIL\/|UNNUMBERED)/i.test(clean)) return null;
  const fy = /(?:^|\/)((?:20)?\d\d-\d\d)(?=\/|$)/.exec(clean)?.[1] ?? "";
  const m = /(?:^|\/)\s*(([MQ])\s*-?\s*(\d{1,5}))(?=$|[\/\-\s])/i.exec(clean);
  if (m) return { short: m[1].toUpperCase().replace(/\s+/g, ""), letter: m[2].toUpperCase() as "M" | "Q", num: parseInt(m[3], 10), digits: m[3], fy };
  const n = /(?:^|\/)(\d{1,5})$/.exec(clean);
  return n ? { short: n[1], letter: "", num: parseInt(n[1], 10), digits: n[1], fy } : null;
}

/** What was typed, if it is a quotation number. `sure` = written like one (M067, Q-99, 067), not a size or a quantity such as 850. */
export function askedNumber(q: string): { letter: "M" | "Q" | ""; num: number; digits: string; sure: boolean } | null {
  const m = /^\s*(?:([mq])\s*-?\s*)?(\d{1,5})\s*$/i.exec(q);
  return m ? { letter: (m[1]?.toUpperCase() ?? "") as "M" | "Q" | "", num: parseInt(m[2], 10), digits: m[2], sure: !!m[1] || /^0/.test(m[2]) } : null;
}

/** One line of a quotation as it was quoted: what, how many, and the rate for one. */
export interface QuoteLineBrief { d: string; qty: number | null; rate: number | null }
export interface QuoteVersion { id: number; enquiry_id: number; client_id: number; client: string; quote_no: string; revision: number; quote_date: string | null; subtotal: number | null; status: string; lines?: QuoteLineBrief[] | null; web?: string | null; why?: string | null; mfg?: unknown; typ?: string | null; jw?: string | null }

export const rupees = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");
/** The rate as the quotation states it (for one roller), never a multiplied total. */
export function rateText(lines: QuoteLineBrief[] | null | undefined): string {
  const r = [...new Set((lines ?? []).map((l) => l.rate ?? 0).filter((x) => x > 0))].sort((a, b) => a - b);
  return !r.length ? "" : r.length === 1 ? `${rupees(r[0])} each` : `${rupees(r[0])} to ${rupees(r[r.length - 1])} each`;
}
export interface QuoteSet { key: string; short: string; client: string; client_id: number; versions: QuoteVersion[] }

/** The quotations with exactly that number (if none, those whose number begins with what is typed): one set per company and year, newest version first. */
export function quoteSets<T extends QuoteVersion>(rows: T[], q: string, limit = 20): (Omit<QuoteSet, "versions"> & { versions: T[] })[] {
  const a = askedNumber(q);
  if (!a) return [];
  const known = rows.map((r) => ({ r, p: quoteParts(r.quote_no) })).filter((x): x is { r: T; p: NonNullable<ReturnType<typeof quoteParts>> } => !!x.p && (!a.letter || x.p.letter === a.letter));
  let hit = known.filter((x) => x.p.num === a.num);
  if (!hit.length) hit = known.filter((x) => x.p.digits.startsWith(a.digits) || String(x.p.num).startsWith(a.digits));
  const sets = new Map<string, Omit<QuoteSet, "versions"> & { versions: T[] }>();
  for (const { r, p } of hit) {
    const key = `${r.client_id}|${p.letter}${p.num}|${p.fy.slice(-5)}`;
    const s = sets.get(key) ?? sets.set(key, { key, short: p.short, client: r.client, client_id: r.client_id, versions: [] }).get(key)!;
    s.versions.push(r);
  }
  const latest = (s: { versions: T[] }) => s.versions[0]?.quote_date ?? "";
  for (const s of sets.values()) s.versions.sort((x, y) => y.revision - x.revision || (y.quote_date ?? "").localeCompare(x.quote_date ?? "") || y.id - x.id);
  return [...sets.values()].sort((x, y) => latest(y).localeCompare(latest(x))).slice(0, limit);
}
