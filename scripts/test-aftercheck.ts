// READ-ONLY: did the test create an enquiry?
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name='activity'")).map((r) => r.column_name);
  const tc = cols.find((c) => /^(at|created|created_at|ts|when|on)$/.test(c)) ?? cols[cols.length - 1];
  console.log("activity cols:", cols.join(","), "-> using", tc);
  console.log("enquiries made from a mail in the last 25 minutes:", JSON.stringify(await q(`SELECT a.enquiry_id, a.${tc}::text t, left(a.detail,80) d FROM activity a WHERE a.action='Enquiry created from marketing@ mail' AND a.${tc} > now() - interval '25 minutes'`)));
  console.log("thread:", JSON.stringify(await q("SELECT enquiry_id, client_id, direction, classification, inbox_status, left(subject,60) s FROM emails WHERE thread_hex='1a1a9ef47b0deb48'")));
  process.exit(0);
})();
