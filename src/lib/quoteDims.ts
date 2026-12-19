// The sizes and construction of a roller as a quotation line states them, each in its own box, and what differs between two versions.
import { rupees, type QuoteLineBrief } from "./quoteNumber";

export interface Dims {
  roller: string; coating: string; size: string; shellDia: string; shellThk: string; coatThk: string; bearingNo: string; bearingCentre: string; housing: string;
  totalLen: string; shaftDia: string; pipe: string; journal: string; hardness: string; camber: string; drawing: string; balancing: string;
}
export const DIM_COLS: [keyof Dims, string][] = [
  ["coating", "Coating"], ["size", "Size: dia × face length (mm)"], ["shellDia", "Shell dia (mm)"], ["shellThk", "Shell thickness (mm)"], ["coatThk", "Coating thickness (mm)"],
  ["bearingNo", "Bearing no."], ["bearingCentre", "Bearing centre (mm)"], ["housing", "Bearing housing"], ["totalLen", "Total length (mm)"], ["shaftDia", "Shaft dia (mm)"],
  ["pipe", "Pipe"], ["journal", "Shaft / journal"], ["hardness", "Hardness"], ["camber", "Camber"], ["balancing", "Balancing"], ["drawing", "Drawing no."],
];

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s:.\-]+|[\s.,;:\-]+$/g, "").trim();
const pick = (t: string, re: RegExp) => { const m = re.exec(t); return m ? tidy(m[1]) : ""; };

/** `mfg` is the "Manufacturing & Design Concept" list kept beside a quotation written in the app. */
export function dimsOf(description: string, mfg?: unknown): Dims {
  const t = description.replace(/\r/g, "");
  const all = `${t}\n${Array.isArray(mfg) ? mfg.join("\n") : typeof mfg === "string" ? mfg : ""}`;
  const head = tidy((t.split("\n").find((x) => x.trim()) ?? "").replace(/^\s*\d{1,2}\.\s+/, "").replace(/\s*(complete\s+to\s+size|along\s+with)\b.*$/i, ""));
  const coat = /\bwith\s+(.+?)\s+(?:rubber\s+)?coat(?:ing)?\b/i.exec(head);
  const size = /Dia\.?\s*:?\s*(\d+(?:\.\d+)?)\s*(?:mm)?\.?\s*[xX×*]\s*(\d+(?:\.\d+)?)/i.exec(t);
  const fitted = [...all.matchAll(/Fitted\s+with\s+([^\n/]+)/gi)].map((m) => tidy(m[1])).filter(Boolean);
  return {
    roller: tidy(head.replace(/\s+with\s+.*$/i, "")) || head,
    coating: coat ? tidy(coat[1].replace(/\s+rubber$/i, "")) : "",
    size: size ? `${size[1]} × ${size[2]}` : "",
    shellDia: pick(t, /Shell\s*(?:Dia(?:meter)?|OD)\.?(?:\s*\/\s*OD)?\s*\.?\s*:?\s*(\d+(?:\.\d+)?)/i),
    shellThk: pick(t, /(?:Shell|Pipe)\s*Thickness\.?\s*:?\s*(\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?)/i),
    coatThk: pick(t, /(?:Coating|Rubber|Cover)\s*Thickness\.?\s*:?\s*(\d+(?:\.\d+)?(?:\s*(?:[-–]|to)\s*\d+(?:\.\d+)?)?)/i),
    bearingNo: pick(t, /Bearing\s*(?:No|Number|Size)\.?\s*:?\s*(\d{3,6}(?:\s?[A-Z]{1,4}\b)?(?:\s*\/\s*[A-Z0-9]+)?)/i).replace(/(\d)\s+([A-Z])/, "$1$2"),
    bearingCentre: pick(t, /Bearing\s*Cent(?:er|re)\.?\s*:?\s*(\d+(?:\.\d+)?)/i),
    housing: /bearing\s*housing/i.test(t) ? "Included" : "",
    totalLen: pick(t, /(?:Total|Overall)\s*Length\.?\s*:?\s*(\d+(?:\.\d+)?)/i),
    shaftDia: pick(t, /Shaft\s*Dia(?:meter)?\.?\s*:?\s*(\d+(?:\.\d+)?)/i),
    pipe: pick(all, /Manufactured\s+(?:with|from)\s+([^\n/]*?Pipe)/i),
    journal: [...new Set(fitted)].join(", "),
    hardness: pick(t, /Hardness\.?\s*:?\s*(\d[^\n/]{0,28}?)(?=\s*(?:$|\n|\/|Heat\b|As\s+Per))/im),
    camber: pick(t, /Camber\s*(?:[-:]|on)?\s*(\d+(?:\.\d+)?\s*mm(?:\s*on\s*dia)?)/i),
    balancing: pick(t, /Balanc\w*\s*[-:@]?\s*(\d+\s*(?:MPM|RPM))/i),
    drawing: pick(t, /Drawing\s*no\.?\s*:?\s*([A-Z0-9][A-Z0-9\-\/.]{2,18})/i),
  };
}

/** New roll, or which job work: read from the quotation's own lines, else from its enquiry. */
export function workType(lines: QuoteLineBrief[] | null | undefined, typ?: string | null, jw?: string | null): string {
  const heads = (lines ?? []).map((l) => (l.d.split("\n").find((x) => x.trim()) ?? "").trim());
  const jobs = [["Re-coating", /re-?coat|re-?rubber|re-?cover/i], ["Grinding", /grind/i], ["Repair", /repair|replacement\s+of/i]].filter(([, re]) => heads.some((h) => (re as RegExp).test(h))).map(([n]) => n as string);
  const fresh = heads.some((h) => /^(?:\d{1,2}\.\s*)?new\b/i.test(h));
  if (fresh) return jobs.length ? `New roll and job work: ${jobs.join(" + ")}` : "New roll";
  if (jobs.length) return `Job work: ${jobs.join(" + ")}`;
  return typ === "new_roll" ? "New roll" : jw ? `Job work: ${jw}` : "Job work";
}

const same = (a: string, b: string) => a.toLowerCase().replace(/mm|[^a-z0-9]/g, "") === b.toLowerCase().replace(/mm|[^a-z0-9]/g, "");
const LABEL: Partial<Record<keyof Dims, string>> = { roller: "Roller", coating: "Coating", size: "Dia × FL", shellDia: "Shell OD", shellThk: "Shell thickness", coatThk: "Coating thickness", bearingNo: "Bearing number", bearingCentre: "Bearing centre", housing: "Bearing housing", totalLen: "Total length", shaftDia: "Shaft dia", pipe: "Pipe", journal: "Shaft / journal", hardness: "Hardness", camber: "Camber", balancing: "Balancing", drawing: "Drawing" };
const ORDER: (keyof Dims)[] = ["roller", "size", "coating", "shellDia", "shellThk", "coatThk", "bearingNo", "bearingCentre", "housing", "totalLen", "shaftDia", "pipe", "journal", "hardness", "camber", "balancing", "drawing"];

/** One difference: `before` empty = newly stated, `now` empty = taken out. */
export interface Change { what: string; before: string; now: string }

/** What is different from the version before, one entry each: rate and quantity first. A detail the newer paper simply does not repeat is not a change. */
export function versionChanges(prev: { lines?: QuoteLineBrief[] | null; mfg?: unknown }, cur: { lines?: QuoteLineBrief[] | null; mfg?: unknown }): Change[] {
  const a = prev.lines ?? [], b = cur.lines ?? [];
  if (!a.length || !b.length) return [];
  const n = Math.min(a.length, b.length);
  const found: (Change & { roll: number })[] = [];
  const money = (v: number | null) => (v ? rupees(v) : "—");
  for (let i = 0; i < n; i++) {
    const o = dimsOf(a[i].d, prev.mfg), c = dimsOf(b[i].d, cur.mfg);
    if ((a[i].rate ?? 0) !== (b[i].rate ?? 0)) found.push({ roll: i, what: "Rate", before: money(a[i].rate), now: money(b[i].rate) });
    if ((a[i].qty ?? 0) !== (b[i].qty ?? 0)) found.push({ roll: i, what: "Quantity", before: String(a[i].qty ?? "—"), now: String(b[i].qty ?? "—") });
    for (const k of ORDER) {
      if (!c[k] || same(o[k], c[k])) continue;
      found.push({ roll: i, what: LABEL[k]!, before: o[k], now: c[k] });
    }
  }
  const size = (i: number) => dimsOf(b[i].d, cur.mfg).size || `roller ${i + 1}`;
  // a change that is the same on every roller is said once; otherwise it carries the roller's size
  const out: Change[] = [];
  const key = (x: Change) => `${x.what}|${x.before}|${x.now}`;
  const said = [...new Set(found.map(key))].map((k) => ({ x: found.find((f) => key(f) === k)!, on: found.filter((f) => key(f) === k).map((f) => f.roll) }));
  const all = (on: number[]) => b.length < 2 || on.length === b.length;
  for (const { x, on } of said) if (all(on)) out.push({ what: x.what, before: x.before, now: x.now });
  for (const { x, on } of said) if (!all(on)) out.push({ what: `${x.what} (${on.map(size).join(", ")})`, before: x.before, now: x.now });
  const whole = (l: QuoteLineBrief, mfg: unknown) => { const d = dimsOf(l.d, mfg); return [d.roller, d.size, l.rate ? `at ${rupees(l.rate)}` : ""].filter(Boolean).join(" "); };
  for (const l of b.slice(n)) out.push({ what: "Roller added", before: "", now: whole(l, cur.mfg) });
  for (const l of a.slice(n)) out.push({ what: "Roller removed", before: whole(l, prev.mfg), now: "" });
  return out;
}

export const sameValue = (a: string, b: string) => same(a, b);

/** The whole change in one line: the rate first, then which details changed or were newly written. */
export function summaryLine(changes: Change[]): string {
  const base = (c: Change) => c.what.replace(/\s*\([^)]*\)$/, "");
  const lower = (x: string) => x.replace(/^[A-Z](?=[a-z])/, (m) => m.toLowerCase());
  const rates = [...new Set(changes.filter((c) => base(c) === "Rate").map((c) => `${c.before} → ${c.now}`))];
  const rolls = (name: string, word: string) => { const n = changes.filter((c) => c.what === name).length; return n ? `${n} roller${n > 1 ? "s" : ""} ${word}` : ""; };
  const fields = changes.filter((c) => base(c) !== "Rate" && !c.what.startsWith("Roller "));
  const changed = [...new Set(fields.filter((c) => c.before).map((c) => lower(base(c))))];
  const added = [...new Set(fields.filter((c) => !c.before).map((c) => lower(base(c))))].filter((x) => !changed.includes(x));
  const rest = [rolls("Roller added", "added"), rolls("Roller removed", "removed"), changed.length ? `changed: ${changed.join(", ")}` : "", added.length ? `added: ${added.join(", ")}` : ""].filter(Boolean);
  const rate = rates.length ? `Rate ${rates.join(", ")}` : "Rate unchanged";
  if (!changes.length) return "No change recorded";
  return [rate, ...(rest.length ? rest : ["nothing else changed"])].join(" · ");
}
