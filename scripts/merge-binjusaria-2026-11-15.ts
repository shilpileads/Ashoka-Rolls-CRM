// Binjusaria Papers: the 18 Sep enquiry (3791, a stub made from a status-chase mail) is the SAME order as the 9 May enquiry (3757, with the PO file, quotation, PI, payments).
//  - every mail of the stub moves to 3757; the chase mails of the same conversation that belonged to no enquiry are linked to 3757 too
//  - the stub is binned as a duplicate of 3757 (restorable from the Bin); its empty PO row stays with it
// Also prints the chips the app now plans for two threads (Synopumps, Smart Technika). Dry run by default; APPLY=1 writes. Undo: data/undo-merge-binjusaria-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const stub = 3791, real = 3757;
  const own = await q("SELECT gmail_msg_id id, sent_at::text at FROM emails WHERE enquiry_id=$1", [stub]);
  const loose = await q(`SELECT gmail_msg_id id, sent_at::text at FROM emails WHERE enquiry_id IS NULL AND lower(from_addr) LIKE '%projects@binjusariapapers.com%' AND subject ILIKE '%Manufacturing Status%Delivery Schedule%'`);
  console.log("mails of the stub to move:", own.length, "| loose chase mails to link:", loose.length);
  console.log("the stub:", JSON.stringify(await q("SELECT id, stage, status, duplicate_of FROM enquiries WHERE id=$1", [stub])), "| the real one:", JSON.stringify(await q("SELECT id, stage, status FROM enquiries WHERE id=$1", [real])));
  if (process.env.APPLY === "1") {
    fs.writeFileSync("C:/AshokaRolls/data/undo-merge-binjusaria-2026-11-15.json", JSON.stringify({ stub, real, moved: own, linked: loose }));
    await db.transaction(async (tx) => {
      await tx.query("UPDATE emails SET enquiry_id=$2 WHERE enquiry_id=$1", [stub, real]);
      await tx.query("UPDATE emails SET enquiry_id=$1, client_id=COALESCE(client_id,(SELECT client_id FROM enquiries WHERE id=$1)), matched_by='merged' WHERE gmail_msg_id = ANY($2::text[])", [real, loose.map((m) => m.id)]);
      await tx.query("UPDATE enquiries SET duplicate_of=$2, binned_at=now() WHERE id=$1", [stub, real]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Duplicate enquiry merged',$2)", [real, `The 18 Sep 2026 enquiry made from the delivery-status mail is the same order (same PO BPPL/NEW/011). Its ${own.length} mails and ${loose.length} loose chase mails are now here.`]);
    });
    console.log("MERGED");
  }
  const { auditPlans } = await import("../src/lib/mailLabels");
  const plans = await auditPlans();
  for (const h of ["1a1d9e95ed234ce2", "1a19b0a970a2367f", "1a17ca781f13a50a"]) console.log("plan for", h, "->", JSON.stringify(plans.find((p) => p.hex === h)?.labels ?? "(thread not in the plan)"));
  process.exit(0);
})();
