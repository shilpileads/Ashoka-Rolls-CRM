import { query, run } from "./db";
import { cached } from "./cache";
import { industryFromKey } from "./industryAuto";
import { BULK_SENDER_SRC } from "./bulkSender";
import { askKey } from "./askKey";

/** What the app needs the person to decide or do, worked out from its own checks. Each item names the company, its stage, what is pending and for how long,
 *  and carries the app's own suggestion where it has one. Only real enquiries and the mails about them are ever listed (never mass mail). */
type Base = { client_id: number; company: string; stage: string; days: number | null; thread: string | null; manager: string | null; key?: string };
export type Ask =
  | (Base & { kind: "industry"; suggestion: string | null })
  | (Base & { kind: "manager"; n: number })
  | (Base & { kind: "reply"; enquiry_id: number; subject: string | null; what: string })
  | (Base & { kind: "quote"; enquiry_id: number; subject: string | null });

const STAGE: Record<string, string> = { enquiry: "Enquiry", quoted: "Quotation sent", revised: "Revised quotation", po: "PO received", pi: "PI raised", invoiced: "Invoiced", paid: "Paid" };
const stageOf = (s: string | null, st: string | null) => (st === "lost" ? "Lost" : STAGE[s ?? ""] ?? "Enquiry");
// an enquiry whose first customer mail came from a mass-mail sender is not a real one
const REAL = `NOT EXISTS (SELECT 1 FROM emails bm WHERE bm.enquiry_id=e.id AND bm.direction='in' AND bm.from_addr ~* '${BULK_SENDER_SRC.replace(/'/g, "''")}')`;

export const askItems = () => cached("asks", 60_000, async (): Promise<Ask[]> => {
  const out: Ask[] = [];
  const ind = await query<{ id: number; name: string; sug: string | null; stage: string | null; status: string | null; days: number | null; thread: string | null; mgr: string | null }>(
    `SELECT c.id, c.name, a.result->>'industry' AS sug, l.stage, l.status, (current_date - l.enquiry_date)::int AS days,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=l.id AND m.direction='in' ORDER BY m.sent_at DESC LIMIT 1) AS thread,
            (SELECT u.name FROM app_users u WHERE u.id=COALESCE((SELECT e3.sales_manager_id FROM enquiries e3 WHERE e3.id=l.id), c.sales_manager_id)) AS mgr
     FROM clients c LEFT JOIN client_industry_ai a ON a.client_id=c.id
     JOIN LATERAL (SELECT e.id, e.stage, e.status, e.enquiry_date FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND e.source NOT IN ('Tally','Invoice (Credflow)') AND e.enquiry_date > current_date - 60 AND ${REAL} ORDER BY e.enquiry_date DESC LIMIT 1) l ON true
     WHERE NOT c.hidden AND NOT c.not_a_company AND (c.industry IS NULL OR c.industry='') AND c.name NOT ILIKE 'unknown%' AND c.name NOT ILIKE 'unsorted%'
     ORDER BY l.enquiry_date DESC LIMIT 4`).catch(() => []);
  for (const r of ind) out.push({ kind: "industry", client_id: r.id, company: r.name, suggestion: industryFromKey(r.sug), stage: stageOf(r.stage, r.status), days: r.days, thread: r.thread, manager: r.mgr });
  const mgr = await query<{ id: number; name: string; n: number; stage: string | null; status: string | null; days: number | null; thread: string | null }>(
    `SELECT c.id, c.name, count(*)::int AS n, (array_agg(e.stage ORDER BY e.enquiry_date DESC))[1] AS stage, (array_agg(e.status ORDER BY e.enquiry_date DESC))[1] AS status,
            (current_date - min(e.enquiry_date))::int AS days,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=(array_agg(e.id ORDER BY e.enquiry_date DESC))[1] AND m.direction='in' ORDER BY m.sent_at DESC LIMIT 1) AS thread
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND e.status='open' AND NOT COALESCE(e.dormant,false) AND e.sales_manager_id IS NULL AND c.sales_manager_id IS NULL AND NOT c.hidden
       AND e.source NOT IN ('Tally','Invoice (Credflow)') AND e.enquiry_date > current_date - 60 AND ${REAL}
     GROUP BY c.id, c.name ORDER BY max(e.enquiry_date) DESC LIMIT 4`).catch(() => []);
  for (const r of mgr) out.push({ kind: "manager", client_id: r.id, company: r.name, n: r.n, stage: stageOf(r.stage, r.status), days: r.days, thread: r.thread, manager: null });
  const rep = await query<{ cid: number; eid: number; name: string; days: number; subject: string | null; stage: string | null; status: string | null; thread: string | null; mgr: string | null }>(
    `SELECT e.client_id AS cid, e.id AS eid, c.name, (current_date - max(m.sent_at)::date)::int AS days, max(m.subject) AS subject, max(e.stage) AS stage, max(e.status) AS status,
            (array_agg(m.gmail_msg_id ORDER BY m.sent_at DESC))[1] AS thread, max(u.name) AS mgr
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=COALESCE(e.sales_manager_id, c.sales_manager_id)
     WHERE m.inbox_status='reply' AND m.direction='in' AND m.sent_at < now() - interval '20 hours' AND m.sent_at > now() - interval '45 days' AND ${REAL}
       AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.thread_hex=m.thread_hex AND o.direction<>'in' AND o.sent_at > m.sent_at)
     GROUP BY e.client_id, e.id, c.name ORDER BY max(m.sent_at) ASC LIMIT 5`).catch(() => []);
  for (const r of rep) out.push({ kind: "reply", client_id: r.cid, enquiry_id: r.eid, company: r.name, days: r.days, subject: r.subject, stage: stageOf(r.stage, r.status), thread: r.thread, manager: r.mgr, what: "Client wrote, we have not replied" });
  const q = await query<{ cid: number; eid: number; name: string; days: number; subject: string | null; thread: string | null; mgr: string | null }>(
    `SELECT e.client_id AS cid, e.id AS eid, c.name, (current_date - e.enquiry_date)::int AS days, left(e.subject, 80) AS subject,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' ORDER BY m.sent_at LIMIT 1) AS thread, (SELECT u.name FROM app_users u WHERE u.id=COALESCE(e.sales_manager_id, c.sales_manager_id)) AS mgr
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND NOT COALESCE(e.dormant,false) AND NOT c.hidden AND e.source NOT IN ('Tally','Invoice (Credflow)')
       AND e.enquiry_date BETWEEN current_date - 45 AND current_date - 3 AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) AND ${REAL}
     ORDER BY e.enquiry_date ASC LIMIT 5`).catch(() => []);
  for (const r of q) out.push({ kind: "quote", client_id: r.cid, enquiry_id: r.eid, company: r.name, days: r.days, subject: r.subject, stage: "Enquiry", thread: r.thread, manager: r.mgr });
  // alerts the person has crossed out stay gone
  await run("CREATE TABLE IF NOT EXISTS ask_dismissed (key text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())").catch(() => {});
  const gone = new Set((await query<{ key: string }>("SELECT key FROM ask_dismissed").catch(() => [])).map((r) => r.key));
  return out.map((a) => ({ ...a, key: askKey(a) })).filter((a) => !gone.has(a.key));
});
