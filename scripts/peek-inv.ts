import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const rows = (await db.query<any>(`
    SELECT m.client_id cid, a.filename, a.text_content t FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
    WHERE m.client_id IN (636,638,637,617,618,619) AND a.text_content ILIKE '%tax invoice%' ORDER BY m.client_id`)).rows;
  for (const r of rows) {
    const t: string = r.t.replace(/\s+/g, " ");
    const i = t.search(/Buyer|Bill to|Consignee|Ship to|Billed to/i);
    console.log(`#${r.cid} ${r.filename}: ${i >= 0 ? t.slice(i, i + 420) : t.slice(0, 300)}\n`);
  }
  // the bill-only PDFs of 618/637 (BDR)
  const b = (await db.query<any>(`SELECT m.client_id cid, m.subject, left(m.body_text,600) b FROM emails m WHERE m.client_id IN (637,618,917) AND m.subject ILIKE '%BDR%' LIMIT 2`)).rows;
  console.log(JSON.stringify(b, null, 1));
  const po = (await db.query<any>(`SELECT p.po_no, p.value::text v, e.client_id FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=920`)).rows;
  console.log(po);
  process.exit(0);
})();
