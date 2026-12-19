// What the app did by itself: every quotation, PO, PI, invoice or payment that appeared since the last look is written to a log,
// shown on the Updates page with an unread count, and (when an address is set) mailed once a day as a summary.
import { one, query, run } from "./db";
import { sendMail } from "./gmail";
import { gmailConfigured } from "./gmail";

const TABLES = [
  { kind: "quote", table: "quotes", no: "quote_no", amount: "NULLIF((SELECT sum(l.qty*l.unit_price) FROM quote_lines l WHERE l.quote_id=t.id),0)", extra: "AND NOT t.is_test" },
  { kind: "po", table: "purchase_orders", no: "po_no", amount: "t.value", extra: "" },
  { kind: "pi", table: "proforma_invoices", no: "pi_no", amount: "t.amount", extra: "" },
  { kind: "invoice", table: "invoices", no: "invoice_no", amount: "t.amount", extra: "" },
  { kind: "payment", table: "payments", no: "reference", amount: "t.amount", extra: "" },
] as const;

export const KIND_LABEL: Record<string, string> = { quote: "Quotation", po: "PO", pi: "PI", invoice: "Tax invoice", payment: "Payment" };

async function getSet(k: string) { return (await one<{ value: string }>("SELECT value FROM settings WHERE key=$1", [k]))?.value ?? null; }
async function putSet(k: string, v: string) { await run("INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [k, v]); }

/** Looks for records created since the last look (by the mail sync, Tally, or anyone) and logs them. The first call only sets the starting point. */
export async function collectUpdates(): Promise<number> {
  let added = 0;
  for (const t of TABLES) {
    const key = `upd_wm_${t.table}`;
    const wm = await getSet(key);
    const max = (await one<{ m: number | null }>(`SELECT max(id) AS m FROM ${t.table}`))?.m ?? 0;
    if (wm === null) { await putSet(key, String(max)); continue; }
    if (max <= parseInt(wm, 10)) continue;
    const rows = await query<{ id: number; enquiry_id: number; client_id: number; no: string | null; amount: number | null }>(
      `SELECT t.id, t.enquiry_id, e.client_id, t.${t.no} AS no, ${t.amount} AS amount FROM ${t.table} t JOIN enquiries e ON e.id=t.enquiry_id WHERE t.id > $1 ${t.extra} ORDER BY t.id LIMIT 300`, [parseInt(wm, 10)]);
    for (const r of rows) {
      await run("INSERT INTO automap_log (kind, enquiry_id, client_id, ref_id, detail, amount) VALUES ($1,$2,$3,$4,$5,$6)", [t.kind, r.enquiry_id, r.client_id, r.id, r.no, r.amount]);
      added++;
    }
    await putSet(key, String(max));
  }
  return added;
}

export async function pendingMatches(): Promise<number> {
  return (await one<{ n: number }>("SELECT count(DISTINCT kind || subject_id)::int AS n FROM match_suggestions WHERE status='pending'").catch(() => undefined))?.n ?? 0;
}

export async function unseenUpdates(): Promise<number> {
  return (await one<{ n: number }>("SELECT count(*)::int AS n FROM automap_log WHERE NOT seen").catch(() => undefined))?.n ?? 0;
}

/** Once a day after 8 pm, if an address is set and there is something new: a short summary from marketing@. */
export async function maybeSendDigest(): Promise<void> {
  const to = await getSet("digest_to");
  if (!to || !gmailConfigured()) return;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  if (now.getHours() < 20 || (await getSet("digest_last")) === today) return;
  const since = (await getSet("digest_since")) ?? "1970-01-01";
  const rows = await query<{ kind: string; detail: string | null; amount: number | null; company: string; enq: string }>(
    `SELECT l.kind, l.detail, l.amount, c.name AS company, e.enquiry_no AS enq FROM automap_log l JOIN enquiries e ON e.id=l.enquiry_id JOIN clients c ON c.id=e.client_id WHERE l.at > $1::timestamptz ORDER BY l.at`, [since]);
  const waiting = (await one<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE inbox_status IN ('new','reply')"))?.n ?? 0;
  await putSet("digest_last", today);
  if (!rows.length && !waiting) return;
  const money = (n: number | null) => (n ? ` Rs ${Math.round(n).toLocaleString("en-IN")}` : "");
  const lines = rows.slice(0, 60).map((r) => `- ${KIND_LABEL[r.kind]} ${r.detail ?? ""}${money(r.amount)}: ${r.company} (${r.enq})`);
  const text = `Ashoka Rolls: today in the app\n\n${waiting ? `${waiting} mail(s) waiting for you (new enquiries or replies): http://192.168.1.11:3100/mail\n\n` : ""}${rows.length ? `Added by itself (${rows.length}):\n${lines.join("\n")}${rows.length > 60 ? `\n...and ${rows.length - 60} more` : ""}\n\nAll updates: http://192.168.1.11:3100/updates\n` : ""}`;
  await sendMail({ to, subject: `Ashoka Rolls: ${rows.length} update(s), ${waiting} waiting`, text, attachments: [] });
  await putSet("digest_since", now.toISOString());
}
