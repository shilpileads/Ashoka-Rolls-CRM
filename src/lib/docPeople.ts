// The people named on a client's paper (challan, PI): read from it, and saved to the company's contacts so every mail draft can offer them.
import { one, query, run } from "./db";
import { fuzzyCompanies } from "./fuzzy";
import { str } from "./docRead";
import type { ChallanPerson, ChallanSaved } from "./challanTypes";

const OURS_MAIL = /ashokaroll|amdllp/i;
export const EMAIL = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+/g;
const digits = (s: string) => s.replace(/\D/g, "").slice(-10);

/** What the AI found, plus any email address in the file's own text that it missed. Our own people are left out; those already saved are marked. */
export async function readPeople(list: unknown, text: string, company: string): Promise<ChallanPerson[]> {
  const people: ChallanPerson[] = [];
  const addPerson = (p: { name?: unknown; designation?: unknown; email?: unknown; phone?: unknown }) => {
    const email = (str(p.email, 120).toLowerCase().match(EMAIL)?.[0] ?? "").replace(/\.+$/, ""), nm = str(p.name, 90), phone = str(p.phone, 40);
    if (OURS_MAIL.test(email) || /ashoka\s*rolls/i.test(nm) || (!email && !nm && !phone)) return;
    const same = people.find((x) => (email && x.email === email) || (!email && nm && x.name.toLowerCase() === nm.toLowerCase()));
    if (same) { same.name ||= nm; same.phone ||= phone; same.designation ||= str(p.designation, 90); return; }
    people.push({ name: nm, designation: str(p.designation, 90), email, phone, add: !!(email || nm), saved: null });
  };
  for (const p of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) addPerson(p);
  for (const m of text.match(EMAIL) ?? []) addPerson({ email: m });
  const top = company ? (await fuzzyCompanies(company, 1))[0] : undefined;
  if (top && top.score >= 0.8) {
    const have = await query<{ name: string | null; email: string | null; phone: string | null }>("SELECT name, email, phone FROM contacts WHERE client_id=$1", [top.id]);
    for (const p of people) {
      const h = have.find((c) => (p.email && (c.email ?? "").toLowerCase() === p.email) || (!p.email && p.name && (c.name ?? "").toLowerCase() === p.name.toLowerCase()));
      if (h) p.saved = h.name || h.email || "saved";
    }
  }
  return people;
}

/** The first ticked person whose email address does not look like one. */
export const badEmail = (people: ChallanPerson[]) => people.find((p) => p.add && p.email.trim() && !new RegExp(`^${EMAIL.source}$`).test(p.email.trim()));

/** Added to the company (never the same email twice) and linked to the enquiry. role "challan" marks them "on the challan" in the mail boxes. */
export async function addPeople(clientId: number, enquiryId: number | null, people: ChallanPerson[], role: "challan" | "pi" | "po" = "challan"): Promise<ChallanSaved["contacts"]> {
  const contacts: ChallanSaved["contacts"] = [];
  for (const p of people) {
    const email = p.email.trim().toLowerCase(), name = p.name.trim(), phone = p.phone.trim(), des = p.designation.trim();
    if (!p.add || (!email && !name)) continue;
    const have = await query<{ id: number; name: string | null; email: string | null; phone: string | null }>("SELECT id, name, email, phone FROM contacts WHERE client_id=$1 ORDER BY is_primary DESC, id", [clientId]);
    let hit = email ? have.find((c) => (c.email ?? "").trim().toLowerCase() === email) : undefined;
    // the same person saved without an email (or this entry has none): fill in, do not make a second one
    if (!hit && name) hit = have.find((c) => (c.name ?? "").trim().toLowerCase() === name.toLowerCase() && (!email || !(c.email ?? "").trim()));
    if (!hit && !email && phone && digits(phone).length === 10) hit = have.find((c) => digits(c.phone ?? "") === digits(phone));
    let id = hit?.id;
    if (id) await run("UPDATE contacts SET name=COALESCE(NULLIF(name,''),NULLIF($2,'')), designation=COALESCE(NULLIF(designation,''),NULLIF($3,'')), email=COALESCE(NULLIF(email,''),NULLIF($4,'')), phone=COALESCE(NULLIF(phone,''),NULLIF($5,'')) WHERE id=$1", [id, name, des, email, phone]);
    else id = (await one<{ id: number }>("INSERT INTO contacts (client_id, name, designation, email, phone, is_primary) VALUES ($1,NULLIF($2,''),NULLIF($3,''),NULLIF($4,''),NULLIF($5,''),false) RETURNING id", [clientId, name, des, email, phone]))!.id;
    if (enquiryId) await run(`INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,$3) ON CONFLICT (enquiry_id, contact_id) DO ${role === "challan" ? "UPDATE SET role='challan'" : "NOTHING"}`, [enquiryId, id, role]);
    contacts.push({ id: id!, name: name || hit?.name || "", email: email || hit?.email || "", isNew: !hit });
  }
  return contacts;
}
