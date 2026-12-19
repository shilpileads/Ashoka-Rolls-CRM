// Emails whose signature/body merely mentions the sister concern "Ashoka ..." were filed under that company.
// This re-homes them (and their enquiries / contacts) to the company they are really about. Nothing is deleted.
import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";

const FREE = new Set(["gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "hotmail.com", "outlook.com", "rediffmail.com", "live.com", "icloud.com", "ymail.com", "aol.com", "protonmail.com"]);
const OWN = /@(ashokarolls\.com|ashokaroll\.com|ashokarollsbharat\.com)$/i;
const addrs = (s: string | null) => (s ?? "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];

(async () => {
  const db = await getDb();
  const q = async <T = any>(s: string, p: unknown[] = []) => (await db.query<T>(s, p)).rows;

  const bad = (await q<{ id: number; name: string }>("SELECT id, name FROM clients WHERE name ILIKE 'ashoka%' OR name ILIKE 'dear ms. ashoka%'")).map((r) => r.id);
  console.log("sister/own-name clients:", bad.length);

  const others = (await q<{ id: number; name: string; in_tally: boolean }>(
    "SELECT id, name, in_tally FROM clients WHERE NOT (id = ANY($1::int[])) AND NOT hidden", [bad]));
  const keyOf = new Map(others.map((c) => [c.id, normName(c.name)]));

  // email address / domain -> client (excluding the sister names)
  const byAddr = new Map<string, number>();
  const domClients = new Map<string, Set<number>>();
  for (const r of await q<{ email: string; client_id: number }>("SELECT lower(email) email, client_id FROM contacts WHERE email LIKE '%@%'")) {
    if (bad.includes(r.client_id) || !keyOf.has(r.client_id)) continue;
    byAddr.set(r.email, r.client_id);
    const d = r.email.split("@")[1];
    if (!FREE.has(d)) { const s = domClients.get(d) ?? new Set<number>(); s.add(r.client_id); domClients.set(d, s); }
  }
  const nameKeys = others.map((c) => ({ id: c.id, key: (keyOf.get(c.id) ?? "") })).filter((x) => x.key.length >= 6);

  const bestByName = (text: string): number | null => {
    const k = normName(text);
    if (!k) return null;
    let best: { id: number; s: number } | null = null;
    for (const c of nameKeys) {
      const r = score(k, c.key);
      if ((r.grade === "exact" || r.grade === "strong") && (!best || r.s > best.s)) best = { id: c.id, s: r.s };
    }
    return best?.id ?? null;
  };
  const clean = (s: string) => s.replace(/^(re|fwd?|fw)\s*:\s*/ig, "").replace(/\s+/g, " ").trim();

  // 1. enquiries filed under the sister names: "Ashoka Rolls - <Company>"
  const enqs = await q<{ id: number; client_id: number; subject: string | null }>(
    "SELECT id, client_id, subject FROM enquiries WHERE client_id = ANY($1::int[])", [bad]);
  let enqMoved = 0, enqNew = 0, enqKept = 0;
  const enqClient = new Map<number, number>();
  for (const e of enqs) {
    const m = clean(e.subject ?? "").match(/ashoka\s*rolls?(?:\s*llp)?\s*[-–:]\s*(.+)$/i);
    const co = m?.[1]?.trim();
    if (!co || /kraft|ashoka/i.test(co) || co.length < 3) { enqKept++; continue; }
    let id = bestByName(co);
    if (!id) {
      const nm = co.replace(/\s*\/.*$/, "").trim();
      const ex = (await q<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [nm]))[0];
      id = ex?.id ?? (await q<{ id: number }>(
        "INSERT INTO clients (name, customer_type, market_type) VALUES ($1,'New Prospect','Domestic') RETURNING id", [nm]))[0].id;
      if (!ex) { enqNew++; keyOf.set(id, normName(nm)); nameKeys.push({ id, key: normName(nm) }); }
    }
    await db.query("UPDATE enquiries SET client_id=$1 WHERE id=$2", [id, e.id]);
    enqClient.set(e.id, id);
    enqMoved++;
  }
  console.log({ enqMoved, enqNew, enqKept });

  // 2. emails filed under the sister names by name match / thread
  const mails = await q<{ gmail_msg_id: string; client_id: number; enquiry_id: number | null; from_addr: string | null; to_addr: string | null; cc_addr: string | null; subject: string | null; direction: string | null }>(
    `SELECT gmail_msg_id, client_id, enquiry_id, from_addr, to_addr, cc_addr, subject, direction FROM emails
     WHERE client_id = ANY($1::int[]) AND COALESCE(matched_by,'') IN ('client_name','thread','')`, [bad]);
  const stats = { byEnquiry: 0, byAddr: 0, byDomain: 0, byName: 0, cleared: 0 };
  const addrClient = new Map<string, Map<number, number>>(); // address -> client votes (for contacts)
  for (const m of mails) {
    let target: number | null = null, how = "";
    if (m.enquiry_id && enqClient.has(m.enquiry_id)) { target = enqClient.get(m.enquiry_id)!; how = "byEnquiry"; }
    if (!target && m.enquiry_id) {
      const e = (await q<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [m.enquiry_id]))[0];
      if (e && !bad.includes(e.client_id)) { target = e.client_id; how = "byEnquiry"; }
    }
    const ext = [...addrs(m.from_addr), ...addrs(m.to_addr), ...addrs(m.cc_addr)].filter((a) => !OWN.test(a));
    if (!target) for (const a of ext) { const c = byAddr.get(a); if (c) { target = c; how = "byAddr"; break; } }
    if (!target) for (const a of ext) {
      const d = a.split("@")[1]; const s = domClients.get(d);
      if (s && s.size === 1) { target = [...s][0]; how = "byDomain"; break; }
    }
    if (!target && m.subject) {
      const mm = clean(m.subject).match(/ashoka\s*rolls?(?:\s*llp)?\s*[-–:]\s*(.+)$/i);
      const c = bestByName(mm?.[1] ?? "");
      if (c) { target = c; how = "byName"; }
    }
    if (target) {
      await db.query("UPDATE emails SET client_id=$1, matched_by='rematch' WHERE gmail_msg_id=$2", [target, m.gmail_msg_id]);
      (stats as any)[how]++;
      for (const a of ext) { const mp = addrClient.get(a) ?? new Map<number, number>(); mp.set(target, (mp.get(target) ?? 0) + 1); addrClient.set(a, mp); }
    } else {
      await db.query("UPDATE emails SET client_id=NULL, matched_by=NULL WHERE gmail_msg_id=$1", [m.gmail_msg_id]);
      stats.cleared++;
    }
  }
  console.log("emails:", mails.length, stats);

  // 3. contacts parked on the sister names: move to the company their mail now belongs to
  const cons = await q<{ id: number; client_id: number; email: string | null }>("SELECT id, client_id, lower(email) email FROM contacts WHERE client_id = ANY($1::int[])", [bad]);
  let cMoved = 0, cLeft = 0;
  for (const c of cons) {
    let to: number | null = null;
    if (c.email) {
      const votes = addrClient.get(c.email);
      if (votes) to = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
      if (!to) {
        const d = c.email.split("@")[1];
        const s = domClients.get(d);
        if (s && s.size === 1 && !FREE.has(d)) to = [...s][0];
      }
    }
    if (to) { await db.query("UPDATE contacts SET client_id=$1, is_primary=false WHERE id=$2", [to, c.id]); cMoved++; } else cLeft++;
  }
  console.log({ contactsMoved: cMoved, contactsLeft: cLeft });

  const after = await q("SELECT c.id, c.name, (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) mails, (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) enq, (SELECT count(*)::int FROM contacts k WHERE k.client_id=c.id) contacts FROM clients c WHERE c.id = ANY($1::int[])", [bad]);
  console.log(after);
  process.exit(0);
})();
