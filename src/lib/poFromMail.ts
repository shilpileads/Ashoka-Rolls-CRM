// The client's PO came by mail and was labelled in Gmail: read the file and record the PO on the enquiry, exactly as the PO screen would.
import fs from "node:fs";
import { one, query, run } from "./db";
import { readPo } from "./poMatch";
import { savePo } from "./poSave";

/** "recorded": saved now. "already": the enquiry has a PO. "unread": no PO number could be read, so nothing was saved. */
export async function poFromMail(enquiryId: number, filePath: string, fileName: string): Promise<"recorded" | "already" | "unread"> {
  const e = await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [enquiryId]);
  if (!e || !fs.existsSync(filePath)) return "unread";
  if ((await query("SELECT 1 FROM purchase_orders WHERE enquiry_id=$1 LIMIT 1", [enquiryId])).length) return "already";
  const buf = fs.readFileSync(filePath);
  const r = await readPo(fileName, buf, e.client_id);
  if (!r.poNo || !(r.value || r.lines.some((l) => l.rate))) return "unread";   // not plainly a PO: left for the PO screen
  const basic = r.lines.reduce((a, l) => a + (parseFloat(l.qty) || 1) * (parseFloat(l.rate) || 0), 0);
  const f = new FormData();
  const put = (k: string, v: string | number | null | undefined) => { if (v != null && v !== "") f.set(k, String(v)); };
  put("enquiry_id", enquiryId); f.set("file", new File([new Uint8Array(buf)], fileName));
  put("po_no", r.poNo); put("po_date", r.date); put("value", r.value ?? Math.round(basic * (1 + (r.gstPct ?? 18) / 100))); put("received_via", "email");
  for (const [k, v] of Object.entries(r.extra)) put(k, v);
  put("bill_name", r.billName); put("notes", r.notes);
  f.set("lines_json", JSON.stringify(r.lines));
  const s = await savePo(f, null);
  if (!s.body.ok) return "unread";
  // the same file came with the mail too: one entry, not two
  await run("DELETE FROM documents WHERE enquiry_id=$1 AND gmail_msg_id IS NOT NULL AND name=$2 AND EXISTS (SELECT 1 FROM documents d WHERE d.enquiry_id=$1 AND d.kind='po' AND d.gmail_msg_id IS NULL)", [enquiryId, fileName]);
  return "recorded";
}

/** The PO file of a mail thread, once its enquiry exists. */
export async function poOfThread(hex: string): Promise<"recorded" | "already" | "unread"> {
  const a = await one<{ enquiry_id: number; filename: string; saved_path: string }>(
    `SELECT m.enquiry_id, x.filename, x.saved_path FROM emails m JOIN email_attachments x ON x.email_key=m.gmail_msg_id
     WHERE m.thread_hex=$1 AND m.direction='in' AND m.enquiry_id IS NOT NULL AND x.saved_path IS NOT NULL AND x.filename ~* '\\.(pdf|jpe?g|png|docx?|xlsx?)$' AND COALESCE(x.kind,'') <> 'drawing'
     ORDER BY (x.filename ~* '\\.pdf$') DESC, m.sent_at DESC, x.id LIMIT 1`, [hex]);
  return a ? poFromMail(a.enquiry_id, a.saved_path, a.filename) : "unread";
}
