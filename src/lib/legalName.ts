// An enquiry message often names the company twice: a short "Party: Dev Bhoomi Paper" line, and the full legal block with the GST number and address
// ("Devbhoomi Pulp and Paper Industries Pvt Ltd.", then the address). The full legal block is the one to use. This finds it, without guessing:
// it must sit next to a GST number, read like a company name, and clearly be the same company as the name typed.

export interface Legal { name: string; address: string; gst: string; state: string }

const GST = /\b(\d{2})[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/;
const OURS = /^(?:09|24)ABNFA7944B/;
const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar",
  "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha",
  "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "36": "Telangana", "37": "Andhra Pradesh",
};
const COMPANY = /\b(pvt\.?\s*ltd|private\s+limited|limited|ltd|llp|industries|mills?)\b\.?\s*$/i;
const ADDRESSY = /\d|village|dist|road|area|plot|khasra|khata|sector|phase|industrial|estate|nagar|tehsil|post\b|p\.o\./i;
const squash = (s: string) => s.toLowerCase().replace(/\b(m\/s|pvt|private|ltd|limited|llp|the|and)\b/g, "").replace(/[^a-z0-9]/g, "");
const samePrefix = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

export function legalFromMessage(message: string, typed: string): Legal | null {
  const lines = String(message ?? "").replace(/\r/g, "").split("\n").map((x) => x.trim());
  const g = lines.findIndex((l) => { const m = GST.exec(l.toUpperCase()); return !!m && !OURS.test(m[0]); });
  if (g < 0) return null;
  const gst = GST.exec(lines[g].toUpperCase())![0];
  const want = squash(typed);
  if (want.length < 4) return null;
  // company-name lines within five lines of the GST number, either side
  const near = lines.map((l, i) => ({ l: l.replace(/^(?:m\/s\.?|party\s*(?:name)?\s*[:\-])\s*/i, "").trim(), i }))
    .filter((x) => Math.abs(x.i - g) <= 5 && x.l.length >= 8 && x.l.length <= 110 && COMPANY.test(x.l) && !/ashoka/i.test(x.l) && samePrefix(squash(x.l), want) >= Math.min(6, want.length))
    .sort((a, b) => squash(b.l).length - squash(a.l).length);
  const best = near[0];
  if (!best || squash(best.l).length < want.length) return null;
  const address: string[] = [];
  for (let i = best.i + 1; i < lines.length && address.length < 3; i++) {
    const l = lines[i];
    if (!l) { if (address.length) break; continue; }
    if (GST.test(l.toUpperCase()) || /sales\s*manager|kind\s*attn|^(?:mob|phone|e-?mail|contact)\b/i.test(l) || !ADDRESSY.test(l)) break;
    address.push(l.replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/[,\s]+$/, ""));
  }
  return { name: best.l.replace(/\s+/g, " "), address: address.join(", "), gst, state: STATES[gst.slice(0, 2)] ?? "" };
}
