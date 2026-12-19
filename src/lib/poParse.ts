// Reading the words of a purchase order into order details and order lines. Best effort, never final: the person confirms and edits everything.
// The common layout is the Tally-style PO ("Invoice To", "Consignee (Ship to)", "Voucher No.", a table of Description / Rate / Quantity); other layouts fall back to the simpler patterns in poMatch.ts.

export interface PoLineRead { description: string; roller: string; work: string; dia: string; fl: string; qty: string; rate: string; hsn: string }
export interface PoHeaderRead { poNo: string; date: string; billName: string; billAddress: string; shipAddress: string; contactPhone: string; deliveryTerms: string; gstPct: number | null }

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const numOf = (s: string | undefined) => { const x = parseFloat(String(s ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
const tidy = (s: string) => s.replace(/[\t ]+/g, " ").replace(/\s*\n\s*/g, ", ").replace(/(,\s*)+/g, ", ").replace(/^[\s,:\-]+|[\s,]+$/g, "").trim();

/** "1-Nov-26", "01 November 2026", "01.11.2026", "1/11/26" -> yyyy-mm-dd, or "". */
export function isoDate(s: string | undefined | null): string {
  const t = String(s ?? "");
  let m = /(\d{1,2})[-\s.\/]([A-Za-z]{3})[a-z]*[-\s.,\/]*(\d{2,4})\b/.exec(t);
  if (m && MON.indexOf(m[2].toLowerCase()) >= 0) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${String(MON.indexOf(m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})\b/.exec(t);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bC\.i\./i, "C.I.");

/** What a description says about the roller: its name, the kind of work, the size. */
export function describeLine(desc: string): { roller: string; work: string; dia: string; fl: string } {
  const d = desc.replace(/\s+/g, " ").trim();
  const name = /^(?:\d+\.\s*)?(?:supply\s+of\s+|manufacturing\s+of\s+)?(.+?)\s*(?:\(\s*new\s*\)|\(\s*re-?coat\w*\s*\)|\bcomplete\b|\bwith\b|\bdia\b|,|\(|$)/i.exec(d)?.[1] ?? "";
  const work = /re-?coat|re-?rubber|re-?cover|recover/i.test(d) ? "Re-coating" : /grind/i.test(d) ? "Grinding" : /repair/i.test(d) ? "Repair" : /\(\s*new\s*\)|\bnew\b|supply|manufactur/i.test(d) ? "New roll" : "";
  const sz = /\bdia(?:meter)?\.?\s*[-:]?\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*[xX*×]\s*(\d+(?:\.\d+)?)/i.exec(d);
  return { roller: title(name.replace(/\s+/g, " ").trim()), work, dia: sz?.[1] ?? "", fl: sz?.[2] ?? "" };
}

/** The table of a Tally-style PO: each item starts with its serial number and runs to the line of numbers (amount, unit, rate, quantity, GST %, HSN). */
export function parseLines(text: string): PoLineRead[] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const a = lines.findIndex((l) => /description\s+of\s+goods/i.test(l));
  if (a < 0) return [];
  const out: PoLineRead[] = [];
  let cur: string[] = [];
  let started = false;
  const NUMS = /([\d,]+\.\d{2})\s+(?:PCS|NOS?|EA|SETS?|KGS?|MTRS?)\S*\s+([\d,]+\.\d{2})\s+([\d,]*\.?\d+)\s*(?:PCS|NOS?|EA|SETS?|KGS?|MTRS?)\S*(?:\s+(\d{1,2})\s*%)?(?:\s+(\d{4,8}))?/i;
  for (let i = a + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (/^(total\b|amount\s+chargeable|input\s+(?:igst|cgst|sgst)|output\s+(?:igst|cgst|sgst))/i.test(l)) break;
    if (/^no\.?\s*rate$|^sl$|^\d+\s*of\s*\d+$/i.test(l)) continue;
    const start = /^(\d{1,3})\s+([A-Za-z].*)$/.exec(l);
    const m = NUMS.exec(l);
    if (start && !started) { started = true; cur = [start[2]]; continue; }
    if (m) {
      const prefix = l.slice(0, m.index).trim();
      if (prefix) cur.push(prefix);
      const description = tidy(cur.join(" ")).replace(/,\s/g, ", ");
      const info = describeLine(description);
      const qty = numOf(m[3]) ?? 1;
      out.push({ description, ...info, qty: String(qty), rate: String(numOf(m[2]) ?? ""), hsn: m[5] ?? "" });
      cur = []; started = false;
      continue;
    }
    if (started || cur.length) cur.push(l);
    else if (start) { started = true; cur = [start[2]]; }
  }
  return out;
}

/** Number, date, who it is billed to and delivered to, contact, delivery terms. */
export function parseHeader(text: string): PoHeaderRead {
  const t = text.replace(/\r/g, "");
  const flat = t.replace(/\s+/g, " ");
  const after = (re: RegExp) => re.exec(t)?.[1] ?? "";
  const poNo = tidy(after(/Voucher\s*No\.?\s*\n\s*([^\n]{3,40})/i) || after(/\b(?:P\.?O\.?|Purchase\s+Order|Order)\s*(?:No\.?|Number|#)\s*[:\-]?\s*\n?\s*([A-Z0-9][^\n]{2,40})/i));
  const date = isoDate(after(/\bDated\b\s*[:\-]?\s*\n?\s*([^\n]{6,20})/i)) || isoDate(after(/\b(?:PO|order)\s*date\s*[:\-]?\s*([^\n]{6,20})/i));
  const inv = after(/Invoice\s*To\s*\n([\s\S]*?)(?:\n\s*(?:GSTIN|Consignee|State Name)|$)/i).split("\n").map((x) => x.trim()).filter(Boolean);
  const ship = after(/Consignee\s*\(?\s*Ship\s*to\s*\)?\s*\n([\s\S]*?)(?:\n\s*(?:e-?mail|GSTIN|State Name|Supplier)|$)/i).split("\n").map((x) => x.trim()).filter(Boolean);
  const phone = /contact\s*(?:no\.?|number|person)?\s*[-:]?\s*(\+?\d[\d\s-]{8,14}\d)/i.exec(flat)?.[1] ?? "";
  const terms = tidy(after(/Terms\s+of\s+Delivery\s*\n([\s\S]*?)\n\s*Sl\b/i)).replace(/\s*CONTACT NO[^,]*,?/i, "");
  const gst = /(\d{1,2})\s*%\s*\d{4,8}\b/.exec(flat)?.[1];
  return { poNo, date, billName: inv[0] ?? "", billAddress: tidy(inv.slice(1).join(", ")), shipAddress: tidy(ship.join(", ")), contactPhone: phone.replace(/\s+/g, ""), deliveryTerms: terms.slice(0, 240), gstPct: gst ? +gst : null };
}
