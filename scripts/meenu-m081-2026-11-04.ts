// Records Meenu Paper Mills' new Size Press Top Roller enquiry (told verbally to Anjani, 04.11.2026) and quotation M081 (own PDF, not marked sent). Uses the same actions as the chat. Undo: from the chat card data in chat_pending, or delete enquiry/quote by id printed.
// @ts-nocheck
import path from "node:path";
import { getDb } from "../src/lib/db";
import { execute, ensurePending, preview } from "../src/lib/chat/actions";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const cl = await q("SELECT id,name FROM clients WHERE name ILIKE 'meenu paper%'"); console.log(cl);
  const an = await q("SELECT id,name,phone,role,active FROM app_users WHERE name ILIKE 'anjani%'"); console.log(an);
  if (cl.length !== 1 || an.length !== 1) { console.log("not unique, stopping"); process.exit(1); }
  await ensurePending();
  const pdf = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "Meenu Paper Mills - Quotation for New Roller - ARLLP-SSPMPL-2026-27-M081.pdf");
  const a1 = { client_id: cl[0].id, enquiry_type: "new_roller" === "x" ? "" : "new_roll", enquiry_date: "2026-11-04", source: "Verbal (told to sales manager)", sales_manager_id: an[0].id, subject: "New Size Press Top Roller - Ash Rock", rolls: [{ type: "New Size Press Top Roller", qty: 1, dia: 800, fl: 2450, coating: "Ash Rock", shell_thk: 40, notes: "Manufactured with M.S. seamless pipe, C.I. gudgeons, EN-9 journals, dynamic balance as required." }] };
  console.log(await preview("create_enquiry", a1));
  const r1 = await execute("create_enquiry", a1); console.log(r1);
  const eid = r1.undo.id;
  const a2 = { enquiry_id: eid, file_path: pdf, quote_no: "ARLLP/SSPMPL/2026-27/M081", quote_date: "2026-11-04", lines: [{ description: "New Size Press Top Roller - Ash Rock Coating\nFinished Diameter : 800 mm\nFace Length : 2450 mm\nShell Thickness : 40 mm", qty: 1, unit_price: 738000, roll_no: 1 }], validity: "15 Days", delivery: "At earliest", payment_terms: "50% advance & balance against P.I.", sales_name: "Anjani", sales_phone: "+91-9871986810", sent: false };
  console.log(await preview("attach_quotation", a2));
  console.log(await execute("attach_quotation", a2));
  process.exit(0);
})();
