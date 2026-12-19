// Merges the three records of ONE customer and ONE order into one:
//   companies  "ABDULLAH ABDULAZIZ AL RAJHI TRANSPO" and "Alrajhi Corp"  ->  "Abdullah Abdulaziz Al Rajhi Industrial Factory" (their names stay as "also known as")
//   enquiries  the Alrajhi Corp enquiry (quotation 0240, the PI and PO mails) becomes THE row: the Tally invoice UP/E-11/25-26 and the 25 Jul receipt are moved onto it, the two billing-only placeholder rows are binned (restorable)
//   PI         ARLLP/PI/E-012/25-26 of 15 May 2025 (USD 6,820, 100% advance) is recorded from the file in the mail
// Dry run by default; APPLY=1 writes. Undo: restore the database backup taken before; the ids moved are in data/undo-merge-rajhi-2026-11-12.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const one = async (name: string) => (await q("SELECT id, name FROM clients WHERE name ILIKE $1 AND NOT hidden", [name]))[0];
  const main = await one("Abdullah Abdulaziz Al Rajhi Industrial Factory"), tr = await one("ABDULLAH ABDULAZIZ AL RAJHI TRANSPO%"), corp = await one("Alrajhi Corp");
  console.log("companies:", JSON.stringify({ main, tr, corp }));
  if (!main || !tr || !corp) { console.log("a company was not found: nothing done"); process.exit(1); }
  const enqOf = async (cid: number) => await q("SELECT id, source, stage, status, enquiry_date::text d FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL", [cid]);
  const eMain = await enqOf(main.id), eTr = await enqOf(tr.id), eCorp = await enqOf(corp.id);
  console.log("enquiries:", JSON.stringify({ factory: eMain, transpo: eTr, corp: eCorp }));
  const keep = eCorp.find((e) => e.id === 5039) ?? eCorp[0];
  const billing = [...eMain, ...eTr].filter((e) => e.source === "Tally");
  const inv = billing.length ? await q("SELECT id, invoice_no, amount, enquiry_id FROM invoices WHERE enquiry_id = ANY($1::int[])", [billing.map((e) => e.id)]) : [];
  const pay = billing.length ? await q("SELECT id, amount, paid_on::text d, enquiry_id, invoice_id FROM payments WHERE enquiry_id = ANY($1::int[])", [billing.map((e) => e.id)]) : [];
  const docs = billing.length ? await q("SELECT id, kind, name FROM documents WHERE enquiry_id = ANY($1::int[])", [billing.map((e) => e.id)]) : [];
  console.log("main enquiry:", keep?.id, "| billing rows to bin:", billing.map((e) => e.id).join(","), "| invoices to move:", JSON.stringify(inv), "| payments:", JSON.stringify(pay), "| documents:", JSON.stringify(docs));
  const piFile = (await q("SELECT a.saved_path, a.filename FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.enquiry_id=$1 AND a.filename ILIKE 'PR ARLLP 012%' AND a.saved_path IS NOT NULL LIMIT 1", [keep.id]))[0];
  const havePI = (await q("SELECT id FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no ILIKE '%E-012%'", [keep.id]))[0];
  console.log("PI file:", piFile?.filename, "| PI already recorded:", !!havePI);
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-merge-rajhi-2026-11-12.json", JSON.stringify({ main, tr, corp, keep: keep.id, billing: billing.map((e) => e.id), invoices: inv, payments: pay, documents: docs }));
  const { mergeClients } = await import("../src/lib/tally");
  await mergeClients(tr.id, main.id);
  await mergeClients(corp.id, main.id);
  await db.transaction(async (tx) => {
    const ids = billing.map((e) => e.id);
    if (ids.length) {
      await tx.query("UPDATE invoices SET enquiry_id=$2 WHERE enquiry_id = ANY($1::int[])", [ids, keep.id]);
      await tx.query("UPDATE payments SET enquiry_id=$2 WHERE enquiry_id = ANY($1::int[])", [ids, keep.id]);
      await tx.query("UPDATE documents SET enquiry_id=$2 WHERE enquiry_id = ANY($1::int[])", [ids, keep.id]);
      if (inv.length) await tx.query("UPDATE payments SET invoice_id=$2 WHERE enquiry_id=$1 AND invoice_id IS NULL", [keep.id, inv[0].id]);
      await tx.query("UPDATE enquiries SET duplicate_of=$2, binned_at=now() WHERE id = ANY($1::int[])", [ids, keep.id]);
    }
    await tx.query("UPDATE enquiries SET stage='paid', status='won' WHERE id=$1", [keep.id]);
    if (!havePI) await tx.query("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, currency, advance_received, pdf_url, source, unit_id) VALUES ($1,'ARLLP/PI/E-012/25-26','2025-05-15',6820,'USD',6764,$2,'mail',2)", [keep.id, piFile?.saved_path ?? null]);
    await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Records merged','Same customer and order: the Tally invoice UP/E-11/25-26 (USD 6,820), the 25 Jul 2025 advance receipt (USD 6,764) and PI ARLLP/PI/E-012/25-26 of 15 May 2025 are now on this enquiry')", [keep.id]);
  });
  console.log("DONE");
  console.log("company now:", JSON.stringify(await q("SELECT id, name FROM clients WHERE id=$1", [main.id])), "aliases:", JSON.stringify((await q("SELECT alias FROM client_aliases WHERE client_id=$1", [main.id])).map((r) => r.alias)));
  console.log("its enquiries:", JSON.stringify(await q("SELECT id, stage, status, duplicate_of, source FROM enquiries WHERE client_id=$1 ORDER BY id", [main.id])));
  console.log("on the main enquiry:", JSON.stringify({ invoices: await q("SELECT invoice_no, invoice_date::text d, amount FROM invoices WHERE enquiry_id=$1", [keep.id]), payments: await q("SELECT paid_on::text d, amount, invoice_id FROM payments WHERE enquiry_id=$1", [keep.id]), pi: await q("SELECT pi_no, pi_date::text d, amount, currency FROM proforma_invoices WHERE enquiry_id=$1", [keep.id]) }));
  process.exit(0);
})();
