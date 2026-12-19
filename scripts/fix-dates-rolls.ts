// 1) roll names that are really quantities ("1 no", "2 nos") get the real name from the enquiry's own line.
// 2) an enquiry cannot be received after the quotation sent for it: pull its date back to its first mail / quote.
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const QTY = /^\s*(\d+)\s*(no|nos|nos\.|pcs?|numbers?)?\.?\s*$/i;
  const rolls = (await db.query<{ id: number; roll_type: string | null; qty: number | null; subject: string | null; remarks: string | null }>(
    `SELECT r.id, r.roll_type, r.qty, e.subject, e.remarks FROM enquiry_rolls r JOIN enquiries e ON e.id=r.enquiry_id
     WHERE r.roll_type ~* '^ *[0-9]+ *(nos?|pcs?|numbers?)? *[.]? *$'`)).rows;
  for (const r of rolls) {
    const fromRemarks = (r.remarks ?? "").split("|")[0]?.trim() ?? "";
    const fromSubject = (r.subject ?? "").split("|")[0].split(/\s[—–-]\s/).slice(1).join(" - ").trim();
    const name = [fromRemarks, fromSubject].find((x) => x && x.length > 2 && x.length < 70 && !QTY.test(x) && !/^from email/i.test(x));
    const qty = r.qty ?? parseInt(QTY.exec(r.roll_type ?? "")?.[1] ?? "", 10);
    if (name) {
      await db.query("UPDATE enquiry_rolls SET roll_type=$2, qty=COALESCE(qty,$3) WHERE id=$1", [r.id, name, Number.isFinite(qty) ? qty : null]);
      console.log(`roll ${r.id}: "${r.roll_type}" -> "${name}"`);
    } else console.log(`roll ${r.id}: "${r.roll_type}" no name found (subject: ${(r.subject ?? "").slice(0, 60)})`);
  }
  const d = await db.query(
    `WITH first_q AS (SELECT enquiry_id, min(quote_date) AS qd FROM quotes WHERE quote_date IS NOT NULL GROUP BY enquiry_id),
          first_m AS (
            SELECT e.id AS enquiry_id, min(m.sent_at::date) AS md
            FROM enquiries e JOIN first_q f ON f.enquiry_id=e.id
            JOIN emails m ON m.client_id=e.client_id AND m.direction='in' AND m.classification IN ('enquiry','followup')
                         AND m.sent_at::date <= f.qd AND m.sent_at::date >= f.qd - 45
            GROUP BY e.id)
     UPDATE enquiries e SET enquiry_date = LEAST(f.qd, COALESCE(m.md, f.qd)), received_at = LEAST(f.qd, COALESCE(m.md, f.qd))::timestamptz
     FROM first_q f LEFT JOIN first_m m ON m.enquiry_id=f.enquiry_id
     WHERE e.id=f.enquiry_id AND e.enquiry_date > f.qd`);
  console.log("enquiry dates pulled back:", d.affectedRows);
  process.exit(0);
})();
