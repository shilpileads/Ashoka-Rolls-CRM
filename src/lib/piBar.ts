import { one, query } from "./db";
import { gmailConfigured, SEND_AS } from "./gmail";
import { piTrailOptions } from "./mailTrail";
import { linkBase } from "./quoteBar";
import { piFileName, piMail, piRow } from "./piMail";
import { SIGNATURE_TEXT } from "./quoteMail";

export interface PiBarData {
  piId: number; piNo: string; revision: number; client: string; enquiryId: number;
  md: { id: number; name: string; phone: string | null } | null; mgr: { id: number; name: string; phone: string | null } | null;
  done: { md: string | null; mgr: string | null; approved: string | null; emailed: string | null; sent: string | null };
  people: { id: number; name: string | null; designation: string | null; email: string; main: boolean; on_enq: boolean; on_challan: boolean }[];
  subject: string; body: string; docName: string; signature: string; gmailOk: boolean; sendAs: string;
  trailNote: string;
  threads: { key: string; subject: string; sentAt: string | null; about?: string; href?: string }[]; otherThreads: { key: string; subject: string; sentAt: string | null; about?: string }[]; threadDefault: string;
  linkBase: string;
}

const d = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : null);

/** Everything the buttons on a proforma invoice need: who the MD and the sales manager are, what is already done, the mail ready to go. */
export async function piBarData(id: number): Promise<PiBarData | null> {
  const p = await one<{ pi_no: string | null; revision: number; enquiry_id: number; client: string; manager_id: number | null; md_shared_at: string | null; mgr_shared_at: string | null; handed_at: string | null; approved_at: string | null; emailed_at: string | null; sent_at: string | null; sent_on: string | null }>(
    `SELECT pi.pi_no, pi.revision, pi.enquiry_id, c.name AS client, e.sales_manager_id AS manager_id, pi.md_shared_at::text AS md_shared_at, pi.mgr_shared_at::text AS mgr_shared_at, pi.handed_at::text AS handed_at,
            pi.approved_at::text AS approved_at, pi.emailed_at::text AS emailed_at, pi.sent_at::text AS sent_at, pi.sent_on::text AS sent_on
     FROM proforma_invoices pi JOIN enquiries e ON e.id=pi.enquiry_id JOIN clients c ON c.id=e.client_id WHERE pi.id=$1`, [id]);
  if (!p) return null;
  const md = await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
  const mgr = p.manager_id ? await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE id=$1", [p.manager_id]) : undefined;
  const people = await query<PiBarData["people"][number]>(
    `SELECT ct.id, ct.name, ct.designation, ct.email, (ct.id=e.contact_id) AS main,
            (ct.id=e.contact_id OR EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id)) AS on_enq,
            EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id AND x.role='challan') AS on_challan
     FROM enquiries e JOIN contacts ct ON ct.client_id=e.client_id
     WHERE e.id=$1 AND COALESCE(ct.email,'')<>'' AND ct.email !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)'
     ORDER BY on_challan DESC, main DESC, on_enq DESC, (ct.name IS NULL), ct.name LIMIT 200`, [p.enquiry_id]);
  const mail = await piMail(id);
  const pr = await piRow(id);
  const th = await piTrailOptions(p.enquiry_id).catch(() => ({ options: [], others: [], defaultKey: "none", note: "" }));
  return {
    piId: id, piNo: p.pi_no ?? "", revision: p.revision, client: p.client, enquiryId: p.enquiry_id, md: md ?? null, mgr: mgr ?? null,
    done: { md: d(p.md_shared_at), mgr: d(p.mgr_shared_at ?? p.handed_at), approved: d(p.approved_at), emailed: d(p.emailed_at), sent: d(p.sent_at ?? p.sent_on) },
    people, subject: mail?.subject ?? `Pro-Forma Invoice ${p.pi_no ?? ""}`, body: mail?.body ?? "", signature: SIGNATURE_TEXT, docName: pr ? piFileName(pr).replace(/\.pdf$/i, "") : `Pro-Forma Invoice ${p.pi_no ?? ""}`, gmailOk: gmailConfigured(), sendAs: SEND_AS,
    trailNote: th.note, threads: th.options.map((o) => ({ key: o.key, subject: o.subject, sentAt: o.sentAt, about: o.about, href: o.href })), otherThreads: th.others.map((o) => ({ key: o.key, subject: o.subject, sentAt: o.sentAt, about: o.about })), threadDefault: th.defaultKey,
    linkBase: await linkBase(),
  };
}
