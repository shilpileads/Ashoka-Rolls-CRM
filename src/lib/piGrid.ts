// The other layout our PIs come in (made in a spreadsheet): no "M/s.". The company and the PI number share one line, the address and the date the next one,
// and each roll is one line "no. description  [ROLL]  rate  qty  amount" with its size on the line under it. Reads that layout; returns only what is clearly there.

export interface GridPi {
  company: string; address: string; city: string; state: string; piNo: string; date: string; gstNo: string; gstPct: number | null; interstate: boolean; basic: number | null; grand: number | null;
  lines: { description: string; qty: number; rate: number; amount: number; dia: number | null; fl: number | null }[];
}

const num = (s: string) => { const v = parseFloat(s.replace(/,/g, "")); return Number.isFinite(v) ? v : null; };
const PINO = /\b(ARL[A-Z]*\/[A-Za-z0-9\/\-]*\d{4}-\d{2}\/[A-Za-z0-9\-]+|ARL[A-Z]*\/\d{4}-\d{2}\/[A-Za-z0-9\-]+)\b/;
const COMPANY = /(pvt|private|limited|ltd|llp|industries|mills?|papers?|boards?|packaging|enterprises|corporation|udyog)\b/i;
const STATE: [RegExp, string][] = [[/\bU\.?\s?P\.?\b|uttar pradesh/i, "Uttar Pradesh"], [/\bU\.?\s?K\.?\b|uttarakhand|uttaranchal/i, "Uttarakhand"], [/gujarat|\(GUJ/i, "Gujarat"], [/rajasthan|\(Raj/i, "Rajasthan"], [/haryana|\(HR\b/i, "Haryana"], [/punjab|\(PB\b/i, "Punjab"], [/maharashtra|\(M\.?H/i, "Maharashtra"], [/madhya pradesh|\bM\.P\./i, "Madhya Pradesh"], [/west bengal|\bW\.B\./i, "West Bengal"], [/himachal|\bH\.P\./i, "Himachal Pradesh"]];
const OURS = /^(?:09|24)ABNFA7944B/;

export function parseGridPi(text: string): GridPi {
  const L = text.replace(/\r/g, "").split("\n").map((x) => x.trim()).filter(Boolean);
  const out: GridPi = { company: "", address: "", city: "", state: "", piNo: "", date: "", gstNo: "", gstPct: null, interstate: /\bIGST\b/i.test(text), basic: null, grand: null, lines: [] };
  const dateIn = (s: string) => {
    const m = /\b(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})\b(?!.*\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b)/.exec(s);
    return m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31 ? { iso: `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`, at: m.index } : null;
  };
  // company + PI number on one line; address + date on the next
  const k = L.findIndex((l) => { const m = PINO.exec(l); return !!m && m.index > 5 && COMPANY.test(l.slice(0, m.index)) && !/ashoka/i.test(l); });
  if (k >= 0) {
    const m = PINO.exec(L[k])!;
    out.piNo = m[1]; out.company = L[k].slice(0, m.index).replace(/^m\/s\.?\s*/i, "").replace(/\s+/g, " ").trim();
    const next = L[k + 1] ?? "", d = dateIn(next);
    out.address = (d ? next.slice(0, d.at) : next).replace(/\s+/g, " ").replace(/[,\s]+$/, "").trim();
    if (d) out.date = d.iso;
    out.state = STATE.find(([r]) => r.test(out.address))?.[1] ?? "";
    // the town: the last real word before the state or the PIN code
    const bare = out.address.replace(/\([^)]*\)\s*$/, "").replace(/[-,]?\s*\d{6}\b.*$/, "").replace(/\b(U\.?P\.?|U\.?K\.?|Uttar Pradesh|Uttarakhand|Gujarat|Rajasthan|Haryana|Punjab)\.?\s*$/i, "").replace(/[,\s.\-]+$/, "");
    out.city = (bare.split(/[,\s]+/).filter((w) => /^[A-Za-z]{3,}$/.test(w)).pop() ?? "").trim();
  }
  out.gstNo = [...text.toUpperCase().matchAll(/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/g)].map((m) => m[0]).find((g) => !OURS.test(g)) ?? "";
  // the roll lines
  const ROW = /^(\d{1,2})[.)]?\s+(.+?)\s+(?:ROLLS?\s+|NOS?\.?\s+)?([\d,]+\.\d{2}|[\d,]{3,})\s+(\d{1,3})\s+([\d,]+(?:\.\d{1,2})?)$/i;
  for (let i = 0; i < L.length; i++) {
    const m = ROW.exec(L[i].replace(/\t/g, " ").replace(/\s+/g, " "));
    if (!m) continue;
    const rate = num(m[3]) ?? 0, qty = +m[4], amount = num(m[5]) ?? 0;
    if (!rate || !qty || Math.abs(rate * qty - amount) > Math.max(2, amount * 0.01)) continue;   // the figures must agree, or it is not a roll line
    let description = m[2].trim(), j = i + 1;
    while (j < L.length && /^(size|dia|complete|bearing|shell|face|with|coating|hardness|thickness)\b/i.test(L[j])) { description += " " + L[j].replace(/\s+/g, " "); j++; }
    const sz = /(?:size|dia)\s*[:\-]?\s*(\d{2,4}(?:\.\d+)?)\s*(?:mm)?\s*[xX*×]\s*(\d{3,5}(?:\.\d+)?)/i.exec(description);
    description = description.replace(/[\s\-]+$/, "");
    out.lines.push({ description, qty, rate, amount, dia: sz ? +sz[1] : null, fl: sz ? +sz[2] : null });
  }
  if (out.lines.length) {
    out.basic = out.lines.reduce((a, l) => a + l.amount, 0);
    const pct = /\b(\d{1,2})\s*%\s*([\d,]+(?:\.\d+)?)/.exec(text.replace(/ADV\s*\d+\s*%/gi, ""));
    out.gstPct = pct ? +pct[1] : null;
    const expect = out.basic * (1 + (out.gstPct ?? 18) / 100);
    const seen = [...text.matchAll(/\b[\d,]{3,}(?:\.\d{1,2})?\b/g)].map((m) => num(m[0])).filter((v): v is number => v != null);
    out.grand = seen.find((v) => Math.abs(v - expect) <= 2) ?? null;
  }
  return out;
}
