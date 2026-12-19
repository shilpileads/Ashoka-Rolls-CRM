// One enquiry as the PO upload page shows it, so a PO can be matched to it exactly: its journey and the rate of every roller. Pure types and matching.
export interface CandLine { roller: string; work: string; dia: number | null; fl: number | null; qty: number; rate: number | null }
export interface CandDoc { key: string; kind: "quote" | "pi"; no: string; rev: number; date: string | null; sent: boolean; total: number | null; href: string; lines: CandLine[] }
export interface CandStep { no: string | null; date: string | null; href: string | null }
export interface Candidate { id: number; company: string; date: string | null; work: string; subject: string | null; ref: string | null; rolls: CandLine[]; docs: CandDoc[]; pos: CandStep[]; challans: CandStep[] }
/** A line of the PO being uploaded, as numbers. */
export interface WantLine { roller: string; work: string; dia: number; fl: number; qty: number; rate: number }

const plain = (v: string) => v.toLowerCase().replace(/\b(new|roll|roller|rolls)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const near = (a: number, b: number) => Math.abs(a - b) <= 1;
export const sameSize = (w: WantLine, l: CandLine) => !!w.dia && !!w.fl && l.dia != null && l.fl != null && near(w.dia, l.dia) && near(w.fl, l.fl);
const otherSize = (w: WantLine, l: CandLine) => !!w.dia && !!w.fl && l.dia != null && l.fl != null && !sameSize(w, l);
/** The rate of a quotation / PI line is the PO's rate: the same figure, on a line that is not plainly another size. */
export const sameRate = (want: WantLine[], l: CandLine) => l.rate != null && want.some((w) => w.rate > 0 && Math.round(w.rate) === Math.round(l.rate!) && !otherSize(w, l));
export const sizeOnPo = (want: WantLine[], l: CandLine) => want.some((w) => sameSize(w, l));

/** How many of the PO's lines this enquiry has: by rate (on any quotation or PI) and by size. */
export function score(want: WantLine[], c: Candidate): { rates: number; sizes: number; ratesOf: number; sizesOf: number; on: string[] } {
  const all = [...c.docs.flatMap((d) => d.lines), ...c.rolls];
  const rated = want.filter((w) => w.rate > 0), sized = want.filter((w) => w.dia && w.fl);
  const rates = rated.filter((w) => c.docs.some((d) => d.lines.some((l) => sameRate([w], l)))).length;
  const sizes = sized.filter((w) => all.some((l) => sameSize(w, l))).length;
  const on = c.docs.filter((d) => rated.length && rated.every((w) => d.lines.some((l) => sameRate([w], l)))).map((d) => docName(d));
  return { rates, sizes, ratesOf: rated.length, sizesOf: sized.length, on };
}

export const docName = (d: CandDoc) => `${d.kind === "pi" ? "PI" : "Quotation"} ${d.no}${d.rev > 0 ? ` Rev ${d.rev}` : ""}`;

/** One row per roller, with the rate each quotation / PI gives it. Rows are the same roller when the size (or, without a size, the name) is the same. */
export function matrix(c: Candidate): { line: CandLine; cells: Record<string, CandLine> }[] {
  const rows: { line: CandLine; cells: Record<string, CandLine> }[] = [];
  const fits = (a: CandLine, b: CandLine) => (a.dia != null && a.fl != null && b.dia != null && b.fl != null ? near(a.dia, b.dia) && near(a.fl, b.fl) && (!plain(a.roller) || !plain(b.roller) || plain(a.roller).includes(plain(b.roller)) || plain(b.roller).includes(plain(a.roller))) : plain(a.roller) === plain(b.roller));
  for (const d of c.docs) d.lines.forEach((l, i) => {
    let row = rows.find((r) => !r.cells[d.key] && fits(r.line, l));
    // one roller in each document: the same row even when the wording changed
    if (!row && d.lines.length === 1 && rows.length === 1 && !rows[0].cells[d.key]) row = rows[0];
    if (!row && d.lines.length === rows.length && rows[i] && !rows[i].cells[d.key] && (l.dia == null || rows[i].line.dia == null)) row = rows[i];
    if (!row) rows.push((row = { line: l, cells: {} }));
    else if (row.line.dia == null && l.dia != null) row.line = { ...row.line, dia: l.dia, fl: l.fl };
    row.cells[d.key] = l;
  });
  return rows.length ? rows : c.rolls.map((line) => ({ line, cells: {} }));
}

export type Verdict = "same" | "differs" | "po_blank" | "doc_blank";
export interface CompareField { label: string; docs: string[]; po: string; verdict: Verdict }
export interface CompareLine { title: string; fields: CompareField[] }
export interface Comparison { docs: CandDoc[]; lines: CompareLine[]; differs: string[]; notOnPo: string[] }

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const workKey = (w: string) => w.toLowerCase().replace(/[^a-z]+/g, "").replace(/^recoating$|^recoat.*$|^coating$/, "recoating");
const nameFits = (a: string, b: string) => { const x = plain(a), y = plain(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };

/** The chosen order beside the PO, point by point: roller, type of work, dia, face length, quantity, rate and amount.
 *  It is compared with the latest quotation and the latest PI; nothing is judged on a figure that one side does not give. */
export function compare(want: WantLine[], c: Candidate): Comparison | null {
  const latest = (kind: CandDoc["kind"]) => c.docs.filter((d) => d.kind === kind && d.lines.length).pop();
  const docs = [latest("quote"), latest("pi")].filter((d): d is CandDoc => !!d);
  if (!want.length || !docs.length) return null;
  const used = docs.map(() => new Set<number>());
  const differs = new Set<string>();
  const lines: CompareLine[] = want.map((w, n) => {
    // the same roller on each document: by size, else by name, else the line in the same place
    const found = docs.map((d, k) => {
      const free = (i: number) => !used[k].has(i);
      let i = d.lines.findIndex((l, j) => free(j) && sameSize(w, l));
      if (i < 0) i = d.lines.findIndex((l, j) => free(j) && nameFits(w.roller, l.roller));
      if (i < 0 && d.lines.length === want.length && free(n)) i = n;
      if (i < 0 && d.lines.length === 1 && want.length === 1) i = 0;
      if (i >= 0) used[k].add(i);
      return i >= 0 ? d.lines[i] : undefined;
    });
    const field = <T,>(label: string, mine: T | null, of: (l: CandLine) => T | null, text: (v: T) => string, eq: (a: T, b: T) => boolean): CompareField => {
      const theirs = found.map((l) => (l ? of(l) : null));
      const have = theirs.filter((v): v is T => v !== null);
      const verdict: Verdict = mine === null ? "po_blank" : !have.length ? "doc_blank" : have.every((v) => eq(v, mine)) ? "same" : "differs";
      if (verdict === "differs") differs.add(label.toLowerCase());
      return { label, docs: theirs.map((v) => (v === null ? "—" : text(v))), po: mine === null ? "—" : text(mine), verdict };
    };
    const num = (v: number) => (v > 0 ? v : null), word = (v: string) => (v.trim() ? v.trim() : null);
    return {
      title: want.length > 1 ? `Line ${n + 1} of the PO` : "",
      fields: [
        field("Roller name", word(w.roller), (l) => word(l.roller), (v) => v, nameFits),
        field("Type of work", word(w.work), (l) => word(l.work), (v) => v, (a, b) => workKey(a) === workKey(b)),
        field("Dia (mm)", num(w.dia), (l) => l.dia, (v) => String(v), near),
        field("Face length (mm)", num(w.fl), (l) => l.fl, (v) => String(v), near),
        field("Quantity", num(w.qty), (l) => num(l.qty), (v) => String(v), (a, b) => a === b),
        field("Rate each", num(w.rate), (l) => l.rate, rupees, (a, b) => Math.round(a) === Math.round(b)),
        field("Amount before GST", w.rate > 0 && w.qty > 0 ? w.rate * w.qty : null, (l) => (l.rate != null ? l.rate * l.qty : null), rupees, (a, b) => Math.abs(a - b) <= 1),
      ],
    };
  });
  const notOnPo = docs.flatMap((d, k) => d.lines.filter((_, i) => !used[k].has(i)).map((l) => `${docName(d)}: ${l.roller}${l.dia && l.fl ? ` ${l.dia} × ${l.fl}` : ""}`));
  return { docs, lines, differs: [...differs], notOnPo };
}
