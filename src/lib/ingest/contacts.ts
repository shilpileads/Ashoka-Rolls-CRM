// Builds the contact book from stored emails: name, designation, phone, email per person, GST per company.
import { getDb } from "../db";
import { isOwn } from "./classify";

const TITLE_RX = /\b(purchase|purchasing|procurement|buyer|manager|mgr|head|director|engineer|executive|officer|dgm|agm|gm|vp|vice president|president|proprietor|partner|owner|md|ceo|coo|cfo|incharge|in-charge|supervisor|superintendent|chemist|maintenance|mechanical|production|plant|stores?|accounts?|sales|marketing|general manager|asst\.?|assistant|senior|sr\.?|jr\.?|deputy|projects?|technical|operations?)\b/i;
const GENERIC_LOCAL = /^(info|sales|admin|accounts?|purchase|purchases|store|stores|mail|office|contact|enquiry|inquiry|support|noreply|no-reply|hello|marketing|service|account|hr|billing|dispatch|works|plant)$/i;
const GSTIN_RX = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g;
const MOBILE_RX = /(?:\+?91[\s-]?|\b0)?\b[6-9]\d{4}[\s-]?\d{5}\b/g;
const LABELED_PHONE_RX = /(?:mob(?:ile)?|cell|ph(?:one)?|tel(?:ephone)?|contact|call|m|t|p)\s*(?:no\.?|number|#)?\s*[:.\-]?\s*(\+?[\d][\d\s\-()]{7,16}\d)/gi;

export interface Person { name: string | null; designation: string | null; phones: string[] }

const clean = (s: string) => s.replace(/["'<>]/g, "").replace(/\s+/g, " ").trim();
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

export function cleanName(raw: string | null | undefined, email: string): string | null {
  if (!raw) return null;
  let n = clean(raw).replace(/^(mr|mrs|ms|miss|dr|shri|sri|smt)\.?\s+/i, "");
  if (!n || n.includes("@") || GENERIC_LOCAL.test(n) || n.length < 3 || n.length > 60) return null;
  if (/^[^a-z]*$/i.test(n)) return null;
  if (n === n.toUpperCase() || n === n.toLowerCase()) n = titleCase(n);
  if (n.toLowerCase().replace(/[^a-z]/g, "") === email.split("@")[0].toLowerCase().replace(/[^a-z]/g, "")) return titleCase(n);
  return n;
}

/** Text the sender wrote themselves, minus quoted replies / forwarded blocks. */
function ownText(body: string): string {
  const lines = body.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) break;
    if (/^\s*On .{5,200}wrote:\s*$/i.test(l) || /^\s*-{2,}\s*(original|forwarded)/i.test(l) || /^\s*_{5,}\s*$/.test(l)) break;
    if (/^\s*(from|sent|to|cc|subject)\s*:/i.test(l) && out.length > 4) break;
    out.push(l);
  }
  return out.join("\n");
}

export function parseSignature(body: string, displayName: string | null, email: string): Person {
  const own = ownText(body);
  const lines = own.split("\n").map((l) => l.trim()).filter(Boolean);
  const sig = lines.slice(-16);
  const sigText = sig.join("\n");

  const phones: string[] = [];
  for (const m of sigText.matchAll(LABELED_PHONE_RX)) phones.push(m[1].replace(/\s+/g, " ").trim());
  for (const m of sigText.matchAll(MOBILE_RX)) phones.push(m[0].replace(/\s+/g, " ").trim());
  const digits = (p: string) => p.replace(/\D/g, "");
  const uniq: string[] = [];
  for (const p of phones) {
    const d = digits(p);
    if (d.length < 8 || d.length > 13) continue;
    if (uniq.some((u) => digits(u).endsWith(d.slice(-10)) || d.endsWith(digits(u).slice(-10)))) continue;
    uniq.push(p);
    if (uniq.length >= 3) break;
  }

  let name = cleanName(displayName, email);
  let designation: string | null = null;
  // designation: a short signature line that reads like a job title, ideally right under the name
  for (let i = 0; i < sig.length; i++) {
    const l = sig[i];
    if (l.length > 60 || l.length < 3 || /@|www\.|http|\d{5,}/.test(l)) continue;
    if (/[:.?!;]$/.test(l) || /^(please|kindly|pls|find|could|would|can you|thank|attached|enclosed|regarding|sir|dear)\b/i.test(l) || /\b(information|provided|below|attached|quotation|quote|enquiry|inquiry|request)\b/i.test(l)) continue;
    if (TITLE_RX.test(l) && !/^(thanks|regards|best|dear|with|warm)/i.test(l) && !/\b(pvt|ltd|limited|llp|industries|mills|paper|boards?|packaging)\b/i.test(l)) {
      designation = l.replace(/^[-–|,]+\s*/, "").replace(/[,|]+$/, "").trim();
      if (!name && i > 0 && /^[A-Za-z][A-Za-z.\s]{2,40}$/.test(sig[i - 1]) && sig[i - 1].split(" ").length <= 4) name = cleanName(sig[i - 1], email);
      break;
    }
  }
  return { name, designation, phones: uniq };
}

export interface Pass { emails: number; contactsAdded: number; contactsUpdated: number; gstSet: number }

export async function buildContacts(onProgress?: (p: Pass) => void): Promise<Pass> {
  const db = await getDb();
  const out: Pass = { emails: 0, contactsAdded: 0, contactsUpdated: 0, gstSet: 0 };
  const BATCH = 1500;
  let last = "";
  for (;;) {
    const rows = (await db.query<{
      gmail_msg_id: string; direction: string; from_addr: string | null; from_name: string | null; to_addr: string | null; cc_addr: string | null;
      names: Record<string, string> | null; body_text: string | null; client_id: number;
    }>(
      `SELECT gmail_msg_id, direction, from_addr, from_name, to_addr, cc_addr, names, body_text, client_id
       FROM emails WHERE client_id IS NOT NULL AND direction IN ('in','out') AND gmail_msg_id > $1 ORDER BY gmail_msg_id LIMIT ${BATCH}`, [last])).rows;
    if (rows.length === 0) break;
    last = rows[rows.length - 1].gmail_msg_id;

    for (const r of rows) {
      out.emails++;
      const names = r.names ?? {};
      const split = (s: string | null) => (s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      const people: { email: string; person: Person }[] = [];

      if (r.direction === "in" && r.from_addr && !isOwn(r.from_addr)) {
        const em = r.from_addr.toLowerCase();
        people.push({ email: em, person: parseSignature(r.body_text ?? "", r.from_name ?? names[em] ?? null, em) });
        const g = (r.body_text ?? "").match(GSTIN_RX);
        if (g && g[0]) {
          const res = await db.query("UPDATE clients SET gst_no=$2 WHERE id=$1 AND (gst_no IS NULL OR gst_no='') AND $2 <> '24ABNFA7944B1ZI' AND $2 <> '09ABNFA7944B1ZA'", [r.client_id, g[0]]);
          if ((res.affectedRows ?? 0) > 0) out.gstSet++;
        }
      }
      // everyone else external on the email: name + address only
      const others = [...split(r.to_addr), ...split(r.cc_addr), ...(r.direction === "out" ? [] : [])].filter((a) => a.includes("@") && !isOwn(a));
      for (const a of others) {
        if (people.some((p) => p.email === a)) continue;
        people.push({ email: a, person: { name: cleanName(names[a], a), designation: null, phones: [] } });
      }

      for (const { email, person } of people) {
        if (GENERIC_LOCAL.test(email.split("@")[0]) && !person.name) {
          // role mailbox (info@, purchase@): still worth keeping as a contact address
        }
        const ex = (await db.query<{ id: number; name: string | null; designation: string | null; phone: string | null }>(
          "SELECT id, name, designation, phone FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [r.client_id, email])).rows[0];
        const phone = person.phones.length ? person.phones.join(" / ") : null;
        if (ex) {
          const nName = ex.name || person.name, nDes = ex.designation || person.designation, nPhone = ex.phone || phone;
          if (nName !== ex.name || nDes !== ex.designation || nPhone !== ex.phone) {
            await db.query("UPDATE contacts SET name=$2, designation=$3, phone=$4 WHERE id=$1", [ex.id, nName, nDes, nPhone]);
            out.contactsUpdated++;
          }
        } else {
          await db.query("INSERT INTO contacts (client_id, name, designation, email, phone, is_primary) VALUES ($1,$2,$3,$4,$5,false)", [r.client_id, person.name, person.designation, email, phone]);
          out.contactsAdded++;
        }
      }
    }
    onProgress?.(out);
  }
  return out;
}
