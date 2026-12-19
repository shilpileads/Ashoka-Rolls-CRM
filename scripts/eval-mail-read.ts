// Tests the mail reader against real past mails where the enquiry is already known. Run: npx tsx scripts/eval-mail-read.ts [count]
import { query } from "../src/lib/db";
import { readMail } from "../src/lib/textRead";
import { findClient } from "../src/lib/clientMatch";

(async () => {
  const n = parseInt(process.argv[2] ?? "30", 10);
  const rows = await query<{ gmail_msg_id: string; subject: string; body_text: string; from_addr: string; from_name: string; enq_client: number; cname: string; nrolls: number; etype: string }>(
    `SELECT m.gmail_msg_id, m.subject, m.body_text, m.from_addr, m.from_name, e.client_id AS enq_client, c.name AS cname,
            (SELECT count(*)::int FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AS nrolls, e.enquiry_type AS etype
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE m.direction='in' AND m.sent_at > '2026-05-01' AND length(m.body_text) > 120 AND e.duplicate_of IS NULL AND e.source LIKE 'Email%' AND m.classification IN ('enquiry','Enquiry/RFQ')
     ORDER BY random() LIMIT $1`, [n]);
  let ok = 0, comp = 0, rollsOk = 0, typeOk = 0, tot = 0;
  for (const r of rows) {
    const atts = await query<{ filename: string }>("SELECT filename FROM email_attachments WHERE email_key=$1", [r.gmail_msg_id]);
    const t0 = Date.now();
    const ai = await readMail(r.subject ?? "", r.body_text ?? "", atts.map((a) => a.filename), { name: r.from_name, email: r.from_addr });
    const found = ai ? await findClient(ai.company, r.from_addr) : null;
    const cOk = found?.id === r.enq_client;
    const nr = ai ? (ai.rolls.length || ai.attachments.filter((a) => /\.(pdf|png|jpe?g|dwg)$/i.test(a.file)).length) : 0;
    const rOk = r.nrolls === 0 ? true : nr > 0;
    const tOk = !!ai && ai.work === r.etype;
    tot++; if (cOk) comp++; if (rOk) rollsOk++; if (tOk) typeOk++; if (cOk && rOk) ok++;
    console.log(`${cOk ? "OK " : "BAD"} company: ai="${ai?.company}" -> ${found?.name ?? "-"} | truth="${r.cname}" | rolls ai=${nr} truth=${r.nrolls} ${rOk ? "" : "<<ROLLS"} | work ai=${ai?.work} truth=${r.etype} | ${Date.now() - t0}ms | ${r.from_addr} | ${(r.subject ?? "").slice(0, 40)}`);
  }
  console.log(`\ncompany right ${comp}/${tot}, rolls found ${rollsOk}/${tot}, type right ${typeOk}/${tot}, both company+rolls ${ok}/${tot}`);
  process.exit(0);
})();
