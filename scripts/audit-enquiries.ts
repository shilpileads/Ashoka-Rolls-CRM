// Read-only audit: flags every live enquiry that does not make sense, with the reason. Writes a CSV; changes nothing.
//   npx tsx scripts/audit-enquiries.ts <out.csv>
import fs from "node:fs";
import { query } from "@/lib/db";
const csv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\s+/g, " ")}"`;
async function main() {
  const rows = await query<any>(`
    SELECT e.id, e.enquiry_date, e.stage, e.status, e.enquiry_type, e.source, e.subject, e.remarks, e.reviewed_at, c.id AS cid, c.name AS company, c.in_tally,
      (SELECT count(*) FROM contacts k WHERE k.client_id=c.id)::int AS contacts,
      (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id)::int AS rolls,
      (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (coalesce(r.roll_type,'')<>'' ))::int AS rolls_typed,
      (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (r.dia IS NOT NULL OR r.fl IS NOT NULL OR coalesce(r.drawing_no,'')<>'' OR coalesce(r.other_spec,'')<>''))::int AS rolls_sized,
      (SELECT count(*) FROM documents d WHERE d.enquiry_id=e.id)::int AS docs,
      (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id AND q.is_test IS NOT TRUE)::int AS quotes,
      (SELECT count(*) FROM purchase_orders p WHERE p.enquiry_id=e.id)::int AS pos,
      (SELECT count(*) FROM proforma_invoices p WHERE p.enquiry_id=e.id)::int AS pis,
      (SELECT count(*) FROM invoices i WHERE i.enquiry_id=e.id)::int AS invs,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id)::int AS mails,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification) IN ('enquiry'))::int AS m_enq,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification) IN ('quotation','revised_quotation'))::int AS m_quote,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.has_attachments AND lower(m.classification) NOT IN ('quotation','revised_quotation','po','pi','invoice','invoice_issued','payment','payment_reminder'))::int AS m_out_att_other,
      (SELECT max(m.sent_at) FROM emails m WHERE m.enquiry_id=e.id) AS last_mail
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND NOT c.not_a_company`);
  const now = Date.now(); const out: string[] = ["id,company,enquiry date,stage,status,work,source,problem,what to do,details"]; const cnt: Record<string, number> = {};
  const add = (r: any, problem: string, todo: string, det = "") => { cnt[problem] = (cnt[problem] ?? 0) + 1; out.push([r.id, r.company, r.enquiry_date ? new Date(r.enquiry_date).toISOString().slice(0, 10) : "", r.stage, r.status, r.enquiry_type, r.source, problem, todo, det].map(csv).join(",")); };
  for (const r of rows) {
    const money = r.quotes + r.pos + r.pis + r.invs, tally = r.source === "Tally" || r.source === "Invoice (Credflow)";
    const age = r.enquiry_date ? (now - new Date(r.enquiry_date).getTime()) / 86400000 : 9999;
    const lastAct = r.last_mail ? (now - new Date(r.last_mail).getTime()) / 86400000 : age;
    const hasSub = (r.subject ?? "").trim().length > 3 || (r.remarks ?? "").trim().length > 3;
    if (r.status === "open" && !money && !r.docs && !r.mails && !r.rolls_typed && !hasSub) { add(r, "1 EMPTY: nothing on it at all", "Bin it (no rollers, papers, mail, subject)"); continue; }
    if (r.status === "open" && !money && !r.docs && !r.rolls_typed && r.mails === 0) { add(r, "2 NO DETAIL: no roller, no paper, no mail", "Bin or ask the manager what it was", `subject: ${r.subject ?? ""}`); continue; }
    if (r.status === "open" && !money && r.mails && !r.rolls_typed) add(r, "3 MAIL BUT NO ROLLER: enquiry has mail but no roller details recorded", "Read the mail and fill the roller list", `subject: ${r.subject ?? ""}`);
    else if (r.status === "open" && r.rolls_typed && !r.rolls_sized && !r.docs && !money) add(r, "4 ROLLER WITHOUT SIZE OR DRAWING", "Add size/drawing or ask client", "");
    if (["quoted", "revised"].includes(r.stage) && !r.quotes) add(r, "5 STAGE SAYS QUOTED BUT NO QUOTATION RECORDED", "Upload the quotation PDF (or set stage back to Quotation due)", `mails ${r.mails}, docs ${r.docs}`);
    if (r.quotes && !r.m_quote && r.m_out_att_other) add(r, "6 QUOTATION RECORDED BUT ITS MAIL IS FILED UNDER ANOTHER TYPE (like Troitsk)", "Refile that mail as quotation mail", `${r.m_out_att_other} outgoing mail(s) with attachment`);
    if (r.status === "open" && r.quotes && !r.mails) add(r, "7 QUOTATION BUT NO MAIL AT ALL", "Link the sent mail or mark sent outside email", "");
    if (r.status === "open" && ["enquiry", "quoted", "revised"].includes(r.stage) && lastAct > 365) add(r, "8 OPEN BUT NO ACTIVITY FOR OVER A YEAR", "Mark Lost (No response) or Dormant", `last activity ${Math.round(lastAct / 30)} months ago`);
    if (!r.contacts && !tally) add(r, "9 COMPANY HAS NO CONTACT PERSON", "Add contact from the mail", "");
    if (!tally && r.enquiry_type === "jobwork" && r.rolls_typed === 0 && r.status === "open" && r.mails) add(r, "10 WORK TYPE MAY BE WRONG (no job-work kind on any roller)", "Check New roll vs Job work", "");
    if (!r.enquiry_date) add(r, "11 NO ENQUIRY DATE", "Set the date", "");
    if (r.status === "won" && !tally && !r.pos && !r.invs && !r.pis) add(r, "12 MARKED WON BUT NO PO, PI OR INVOICE", "Find the order paper or reopen", "");
  }
  fs.writeFileSync(process.argv[2], "\ufeff" + out.join("\r\n"));
  console.log(rows.length, "enquiries checked;", out.length - 1, "flags");
  for (const k of Object.keys(cnt).sort()) console.log(String(cnt[k]).padStart(6), k);
}
main().then(() => process.exit(0)).catch((e) => { console.log("ERR", String(e.message).slice(0, 300)); process.exit(1); });
