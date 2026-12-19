import { query } from "./db";
import { listAddresses, tidy } from "./addresses";

export interface AddrHint { address: string | null; city: string | null; state: string | null; from: string }

const STATES = ["Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu & Kashmir", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Odisha", "Punjab", "Rajasthan", "Tamil Nadu", "Telangana", "Uttar Pradesh", "Uttarakhand", "West Bengal", "U.P", "UP", "M.P", "Uttaranchal"];
const OURS = /ashoka|ghaziabad|mohan nagar|201007|ahmedabad|382445|vatva/i;
const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** An address block printed in a mail signature: the line holding a 6-digit PIN code and the lines just above it. */
function fromSignature(body: string): AddrHint[] {
  const lines = body.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const out: AddrHint[] = [];
  lines.forEach((l, i) => {
    const m = /\b([1-9]\d{2}\s?\d{3})\b/.exec(l);
    if (!m || l.length > 140 || /^(>|from:|sent:|subject:)/i.test(l)) return;
    const block: string[] = [l];
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      const t = lines[k];
      if (!t || /@|www\.|http|^(tel|mob|ph|phone|fax|e-?mail|regards|thanks|best|with)/i.test(t) || /^[+\d\s()-]{8,}$/.test(t) || t.length > 90) break;
      block.unshift(t);
    }
    const text = tidy(block.join(", "));
    if (OURS.test(text) || text.length < 12) return;
    const pin = m[1].replace(/\s/g, "");
    const st = STATES.find((s) => new RegExp(`\b${s.replace(/[.]/g, "\.")}\b`, "i").test(l));
    const before = tidy(l.slice(0, m.index).replace(/[-–(]+\s*$/, "")).split(",").pop()?.trim() ?? "";
    const city = before && before.length < 30 && before !== st ? before.replace(/[^A-Za-z .]/g, "").trim() : null;
    out.push({ address: text.replace(new RegExp(`\s*[-–]?\s*${pin.slice(0, 3)}\s?${pin.slice(3)}`), ` - ${pin}`), city: city || null, state: st ?? null, from: "mail signature" });
  });
  return out;
}

/** Addresses we may already know for a company, beyond the ones saved on it: printed on mails from its people, or the town on earlier quotations. */
export async function addressHints(clientId: number): Promise<AddrHint[]> {
  const have = await listAddresses(clientId);
  const known = new Set(have.flatMap((a) => [norm(a.address), norm(`${a.address} ${a.city}`)]));
  const hints: AddrHint[] = [];
  const mails = await query<{ b: string | null }>(
    `SELECT e.body_text AS b FROM emails e
     WHERE e.body_text IS NOT NULL AND e.direction='in'
       AND (e.client_id=$1 OR e.enquiry_id IN (SELECT id FROM enquiries WHERE client_id=$1)
            OR lower(e.from_addr) IN (SELECT lower(email) FROM contacts WHERE client_id=$1 AND email IS NOT NULL))
     ORDER BY e.sent_at DESC LIMIT 40`, [clientId]);
  const seen = new Set<string>();
  for (const m of mails) for (const h of fromSignature(m.b ?? "")) {
    const k = norm(h.address).slice(-18);
    if (seen.has(k) || [...known].some((x) => x && (x.includes(norm(h.address)) || norm(h.address).includes(x)))) continue;
    seen.add(k); hints.push(h);
  }
  const places = await query<{ place: string }>(
    `SELECT DISTINCT q.bill_to_place AS place FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND NOT q.is_test AND q.bill_to_place IS NOT NULL AND q.bill_to_place<>''`, [clientId]);
  for (const p of places) {
    const [city, st] = p.place.split(/\s*[–-]\s*/);
    const state = (st ?? "").replace(/[()]/g, "").trim() || null;
    if (!have.some((a) => norm(a.city) === norm(city))) hints.push({ address: null, city: city.trim(), state, from: "earlier quotation" });
  }
  return hints.slice(0, 5);
}
