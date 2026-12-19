import os from "node:os";
import { one, query } from "./db";
import { gmailConfigured, SEND_AS } from "./gmail";
import { inrPlain } from "./costing";
import { usdFmt } from "./currency";
import { printWork } from "./quoteLines";
import { quoteMail } from "./quoteMail";
import { lastQuoteTrail, trailOptions } from "./mailTrail";

export interface BarData {
  quoteId: number; quoteNo: string; revision: number; client: string; status: string; isTest: boolean; sentToClient: boolean;
  summary: string;
  md: { id: number; name: string; phone: string | null } | null; mgr: { id: number; name: string; phone: string | null } | null;
  done: { md: string | null; mgr: string | null; approved: string | null; emailed: string | null; sent: string | null };
  people: { id: number; name: string | null; designation: string | null; email: string; main: boolean; on_enq: boolean; on_challan: boolean }[];
  subject: string; body: string; trail: { subject: string; sentAt: string | null; kind: "quote" | "client"; about?: string } | null; gmailOk: boolean; sendAs: string;
  /** every mail conversation the quotation could go out on, and the one picked by default */
  threads: { key: string; subject: string; sentAt: string | null; about?: string }[]; otherThreads: { key: string; subject: string; sentAt: string | null; about?: string }[]; threadDefault: string;
  /** the address phones should use in WhatsApp links: the web address set in settings (cloud), else this PC's office-network address */
  linkBase: string;
}

export async function linkBase(): Promise<string> {
  const set = (await one<{ value: string }>("SELECT value FROM settings WHERE key='public_url'"))?.value?.trim();
  if (set) return set.replace(/\/+$/, "");
  const all = Object.values(os.networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n!.address);
  const ip = all.find((a) => a.startsWith("192.168.")) ?? all.find((a) => a.startsWith("10.")) ?? all.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a));
  // WhatsApp only makes an address tappable when it ends in a normal domain, so the office address is written as a name that points to it
  return ip ? `http://${ip.replace(/\./g, "-")}.nip.io:${process.env.PORT ?? "3100"}` : `http://localhost:${process.env.PORT ?? "3100"}`;
}

const d = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : null);

export async function quoteBarData(id: number): Promise<BarData | null> {
  const q = await one<{ quote_no: string; revision: number; quote_date: string; status: string; enquiry_id: number; salutation: string | null; is_test: boolean; client: string; manager_id: number | null;
    md_shared_at: string | null; mgr_shared_at: string | null; handed_at: string | null; approved_at: string | null; emailed_at: string | null; sent_at: string | null }>(
    `SELECT q.quote_no, q.revision, q.quote_date::text AS quote_date, q.status, q.enquiry_id, q.salutation, q.is_test, c.name AS client, e.sales_manager_id AS manager_id,
            q.md_shared_at::text AS md_shared_at, q.mgr_shared_at::text AS mgr_shared_at, q.handed_at::text AS handed_at, q.approved_at::text AS approved_at, q.emailed_at::text AS emailed_at, q.sent_at::text AS sent_at
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.id=$1`, [id]);
  if (!q) return null;
  const lines = await printWork(id);
  const summary = lines.slice(0, 3).map((l, i) => `${i + 1}. ${(l.heading ?? l.description).replace(/\s+/g, " ").slice(0, 90)} - ${l.usd ? usdFmt(l.unit_price) : `Rs ${inrPlain(l.unit_price)}`} each`).join("\n") + (lines.length > 3 ? `\n(+${lines.length - 3} more)` : "") + (lines[0]?.usd ? "" : "\n(GST 18% extra)");
  const md = await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
  const mgr = q.manager_id ? await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE id=$1", [q.manager_id]) : undefined;
  const people = await query<BarData["people"][number]>(
    `SELECT ct.id, ct.name, ct.designation, ct.email, (ct.id=e.contact_id) AS main,
            (ct.id=e.contact_id OR EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id)) AS on_enq,
            EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id AND x.role='challan') AS on_challan
     FROM enquiries e JOIN contacts ct ON ct.client_id=e.client_id
     WHERE e.id=$1 AND COALESCE(ct.email,'')<>'' AND ct.email !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)'
     ORDER BY main DESC, on_challan DESC, on_enq DESC, (ct.name IS NULL), ct.name LIMIT 200`, [q.enquiry_id]);
  const mail = await quoteMail(id);
  const trail = await lastQuoteTrail(q.enquiry_id);
  const th = await trailOptions(q.enquiry_id).catch(() => ({ options: [], others: [], defaultKey: "none" }));
  return {
    quoteId: id, quoteNo: q.quote_no, revision: q.revision, client: q.client, status: q.status, isTest: q.is_test, sentToClient: !!q.sent_at || q.status === "sent", summary,
    md: md ?? null, mgr: mgr ?? null,
    done: { md: d(q.md_shared_at), mgr: d(q.mgr_shared_at ?? q.handed_at), approved: d(q.approved_at), emailed: d(q.emailed_at), sent: d(q.sent_at) },
    people, gmailOk: gmailConfigured(), sendAs: SEND_AS, threads: th.options.map((o) => ({ key: o.key, subject: o.subject, sentAt: o.sentAt, about: o.about })), otherThreads: th.others.map((o) => ({ key: o.key, subject: o.subject, sentAt: o.sentAt, about: o.about })), threadDefault: th.defaultKey, linkBase: await linkBase(),
    subject: mail?.subject ?? `Quotation ${q.quote_no}`, body: mail?.body ?? "", trail: trail ? { subject: trail.subject, sentAt: trail.sentAt, kind: trail.kind, about: trail.about } : null,
  };
}
