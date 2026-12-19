// Decisions for the 17 "no company name" records, each taken from the invoice / mail evidence in data/resolve17.txt
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";

(async () => {
  const db = await getDb();
  const q = async <T = any>(s: string, p: unknown[] = []) => (await db.query<T>(s, p)).rows;
  const log: string[] = [];

  // company named on the invoice -> existing client if one matches, else a new lead
  const findOrCreate = async (name: string, gst?: string) => {
    const k = normName(name);
    const all = await q<{ id: number; name: string; in_tally: boolean }>("SELECT id, name, in_tally FROM clients WHERE NOT hidden AND NOT not_a_company");
    let best: { id: number; name: string; s: number; in_tally: boolean } | null = null;
    for (const c of all) { const r = score(k, normName(c.name)); if ((r.grade === "exact" || r.grade === "strong") && (!best || r.s > best.s)) best = { ...c, s: r.s }; }
    if (best) { log.push(`  "${name}" = existing ${best.in_tally ? "Tally client" : "lead"} #${best.id} ${best.name}`); return best.id; }
    const id = (await q<{ id: number }>(
      "INSERT INTO clients (name, gst_no, customer_type, market_type, serviced_from) VALUES ($1,$2,'New Prospect','Domestic','Ahmedabad') RETURNING id", [name, gst ?? null]))[0].id;
    log.push(`  "${name}" = NEW lead #${id}`);
    return id;
  };
  const merge = async (from: number, into: number, why: string) => { await mergeClients(from, into); log.push(`merged #${from} -> #${into}  (${why})`); };
  const hide = async (id: number, why: string) => { await db.query("UPDATE clients SET manual_hidden=true, hidden=true WHERE id=$1", [id]); log.push(`hidden #${id}  (${why})`); };
  const lead = async (id: number, name: string, why: string) => {
    await db.query("UPDATE clients SET name=$2, not_a_company=false, name_ok=true, hidden=false, manual_hidden=false, customer_type='New Prospect' WHERE id=$1", [id, name]);
    log.push(`kept as lead #${id} "${name}"  (${why})`);
  };

  // invoices that name their buyer
  const sad = await findOrCreate("SADGURUKRUPA PAPER INDUSTRIES LLP", "24ADCFS9296F1ZQ");
  await merge(636, sad, "invoice 221 bills Sadgurukrupa Paper Industries LLP");
  await merge(617, sad, "same invoice 221, master-sheet duplicate row");
  const raj = await findOrCreate("RAJAL PAPER LLP", "24ABCFR1492E1ZF");
  await merge(638, raj, "invoice 65 bills Rajal Paper LLP");
  await merge(619, raj, "same invoice 65, master-sheet duplicate row");

  // same person, two spellings
  await merge(612, 613, "same address naicker_vivek28@yahoo.com");
  await lead(613, "Vivekanand (naicker_vivek28@yahoo.com)", "printing-roller enquiry; company not stated in mail");
  await merge(616, 620, "same address 64.rajesh@gmail.com");
  await lead(620, "Rajesh Singh (64.rajesh@gmail.com)", "printing-roller quotation sent; company not stated");
  await lead(908, "Johanes Sidauruk (Indonesia)", "roll-grinder enquiry from overseas; company not stated");
  await lead(614, "Sachit (sachit6363@gmail.com)", "roll price enquiry; company not stated");

  // not customers
  await hide(922, "income-tax notice forwarded by an advocate");
  await hide(896, "our own accounts mailbox: purchase bills sent to Kheda, salary slips");
  await hide(920, "travel agent bill (boarding passes), a supplier");
  await hide(615, "internal forward of a rate, no buyer");
  await hide(635, "mass mail-out of a rate to newspapers (bounces), no buyer");

  // BDR press roll bill: buyer only on scanned PDFs (needs OCR)
  await merge(637, 618, "same BDR press-roll bill, duplicate master row");
  log.push("left #618 for OCR: BDR press-roll rubber bill, buyer not readable");

  // one invoice counted twice after merging duplicate master rows
  const dups = await q<{ client_id: number; invoice_no: string; ids: number[] }>(
    `SELECT e.client_id, i.invoice_no, array_agg(i.id ORDER BY i.id) ids FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
     WHERE e.client_id = ANY($1::int[]) AND i.invoice_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1`, [[sad, raj]]);
  for (const d of dups) {
    await db.query("DELETE FROM invoices WHERE id = ANY($1::int[])", [d.ids.slice(1)]);
    log.push(`removed ${d.ids.length - 1} duplicate row(s) of invoice ${d.invoice_no} (client #${d.client_id})`);
  }
  console.log(log.join("\n"));
  const left = await q("SELECT id, name FROM clients WHERE not_a_company AND NOT in_tally AND NOT hidden");
  console.log("still to decide:", left);
  process.exit(0);
})();
