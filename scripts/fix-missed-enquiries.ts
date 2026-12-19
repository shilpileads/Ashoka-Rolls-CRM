import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const JUNK = "(noreply|no-reply|alert@|news@|newsletter|edm|mailchimp|brevo|sendgrid|campaign|feedback@|machinio|alibaba|accounts\.google|mailer-daemon|credflow|thomascook|goindigo|amazon|exapro|yoderbrothers|machineseeker)";
  const rows = (await db.query<{ gmail_msg_id: string; t: string; frm: string; subj: string; co: string | null }>(
    `SELECT m.gmail_msg_id, to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, left(m.from_addr,34) frm, left(m.subject,60) subj, c.name co
     FROM emails m LEFT JOIN clients c ON c.id=m.client_id
     WHERE m.direction='in' AND m.enquiry_id IS NULL AND m.inbox_status IS NULL AND m.sent_at > now() - interval '21 days'
       AND m.classification IN ('followup','other') AND COALESCE(m.subject,'') ~* '(enquiry|inquiry|rfq|inq *[#:.-]? *[0-9])'
       AND COALESCE(m.subject,'') !~* '^ *(re|fwd?|fw) *:' AND COALESCE(m.from_addr,'') !~* $1 AND COALESCE(m.subject,'') !~* '(webinar|exhibition|unsubscribe|alert|expo|summit|conference|visitor|booth)'
     ORDER BY m.sent_at`, [JUNK])).rows;
  for (const r of rows) {
    await db.query("UPDATE emails SET classification='enquiry', inbox_status='new' WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
    console.log("now waiting:", r.t, "|", r.frm, "|", r.subj, "|", r.co ?? "(new company)");
  }
  console.log(rows.length, "mails put into New enquiries");
  process.exit(0);
})();
