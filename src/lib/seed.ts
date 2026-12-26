import type { PGlite } from "@electric-sql/pglite";

export interface DbConnection {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

// [job_type, work_type, section, roll_type, coating, thickness, hardness, min, std, unit, dia_from, dia_to, notes]
type R = [string, string, string, string, string, string, string, string, string, string, number | null, number | null, string];
const SQ = "Rs / sq cm";
const RECOAT: R[] = [
  ["Job Work", "Recoating", "Forming Section", "Breast Roll", "Ash Black", "12-15", "100° Shore A", "3", "5", SQ, null, null, "Only Dia and FL needed"],
  ["Job Work", "Recoating", "Forming Section", "Wire Roll", "Ash Ceramic", "3-5", "90° Shore A", "20", "22", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Wire Return Roll / Wire Felt Roll", "Ash Black", "8-10", "100° Shore A", "2.25", "2.5", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Wire Couch Roll", "Ash Fourd", "15-16", "94-98° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Mould Couch Roll", "Ash Softex", "25", "35-45° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Top Wire Breast Roll", "Ash Black", "12-15", "100° Shore A", "3", "5", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Top Wire Breast Roll", "Ash Rock", "12-15", "100° Shore A", "4.25", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Top Wire Couch Roll", "Ash Fourd", "18-20", "95° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Forming Section", "Bottom Wire Couch Roll", "Ash Fourd", "18-20", "95° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Press Top Roll - Plain", "Ash Rock", "17-18", "100° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Press Top Roll - BDR", "Ash Tech Press BD", "22-25", "92-94° Shore A", "10", "12", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Press Bottom Roll - Plain", "Ash Mate", "20-22", "83-88° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Press Bottom Roll - BDR", "Ash Tech Press BD", "22-25", "92-94° Shore A", "10", "12", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Felt Roll", "Ash Nite", "8-10", "100° Shore A", "1.25", "1.5", SQ, null, null, ""],
  ["Job Work", "Recoating", "Press Section", "Felt Roll", "Ash Black", "8-10", "100° Shore A", "2.25", "3", SQ, null, null, ""],
  ["Job Work", "Recoating", "Drying Section", "Screen Roll / Felt Roll", "Ash Nite", "8-10", "100° Shore A", "1.25", "1.5", SQ, null, null, ""],
  ["Job Work", "Recoating", "Drying Section", "Drive Roll", "Ash Black", "8-10", "100° Shore A", "2.25", "2.5", SQ, null, null, ""],
  ["Job Work", "Recoating", "Drying Section", "Touch Roll", "Ash Touch", "22-25", "90° Shore A", "8", "8", SQ, null, null, ""],
  ["Job Work", "Recoating", "Size Press Section", "Size Press Top Roll", "Ash Rock", "18-20", "100° Shore A", "8", "8", SQ, null, null, "Top Roll - Hard"],
  ["Job Work", "Recoating", "Size Press Section", "Size Press Bottom Roll", "Ash Mate", "22-25", "90° Shore A", "8", "8", SQ, null, null, "Bottom Roll - Soft"],
  ["Job Work", "Recoating", "Size Press Section", "Size Press Bottom Roll", "PU Coating", "20-25", "90° Shore A", "30", "30", SQ, null, null, "Bottom Roll - PU"],
  ["Job Work", "Recoating", "Reel Section", "Tambour Roll", "Ash Tan", "10", "95° Shore A", "4", "4.25", SQ, null, null, ""],
  ["Job Work", "Recoating", "Reel Section", "Tambour Roll", "Ash Nite", "8-10", "100° Shore A", "1.5", "1.5", SQ, null, null, ""],
  ["Job Work", "Grinding", "Forming Section", "Combination Roll", "NA", "", "", "2", "2.5", SQ, null, null, "Only Dia and FL needed"],
  ["Job Work", "Grinding", "Reel Section", "Pope Reel", "NA", "", "", "4", "4", SQ, null, null, ""],
  ["Job Work", "Grinding", "Reel Section", "Chilled Roll", "NA", "", "", "2.5", "3.25", SQ, null, null, ""],
  ["Job Work", "Grinding", "Any Section", "Any other roll", "NA", "", "", "0.5", "0.5", SQ, 100, 500, "Except Combination / Pope Reel / Chilled; dia 100-500 mm"],
  ["Job Work", "Grinding", "Any Section", "Any other roll", "NA", "", "", "0.6", "0.6", SQ, 500, 1000, "Except above 3; dia 500-1000 mm"],
  ["Job Work", "Grinding", "Any Section", "Any other roll", "NA", "", "", "0.9", "0.9", SQ, 1000, 99999, "Except above 3; dia 1000 mm and above"],
  ["Job Work", "Repair", "Forming Section", "Felt Roll, Wire Roll - dia up to 400 mm, shaft up to 150 mm", "Bearing seat / shaft repair", "", "", "3000", "4000", "Rs / side", null, null, "As per drawing"],
  ["Job Work", "Repair", "Forming Section", "Felt Roll, Wire Roll - 50-100 mm dia", "Shaft change", "", "", "7000", "8000", "Rs / side", null, null, ""],
  ["Job Work", "Repair", "Forming Section", "Felt Roll, Wire Roll - 100-150 mm dia", "Shaft change", "", "", "9000", "10000", "Rs / side", null, null, ""],
];

export const SECTIONS = ["Forming Section", "Press Section", "Drying Section", "Size Press Section", "Reel Section", "Any Section"];

/** One-off data fixes, each guarded by a settings flag so they never re-apply. */
export async function migrate(db: DbConnection | PGlite): Promise<void> {
  // names that are not a company (web domains, mailing relays, sentence fragments, "Unknown — ..." rows, our own name)
  const NOISE = String.raw`(
      name ~* '^[a-z0-9._-]+\.[a-z]{2,}(\.[a-z]{2})?$' OR name ~* '^[a-z0-9._-]+\.[a-z0-9.-]+\.[a-z]{2,}$' OR name LIKE '%@%'
      OR name ILIKE 'unknown%' OR name ILIKE 'ashoka roll%' OR name ILIKE 'dear %' OR name ~* '^(please|we have|the price|pl\.|gst filed|works\*|company$|boring mill)'
      OR length(name) > 60 OR array_length(string_to_array(trim(name), ' '), 1) > 9)`;
  await db.query(`UPDATE clients SET not_a_company = ${NOISE} WHERE NOT in_tally AND NOT name_ok AND not_a_company IS DISTINCT FROM ${NOISE}`);
  await db.query("UPDATE clients SET not_a_company = false WHERE in_tally AND not_a_company");
  // hidden = not a company AND nothing commercial behind it (no quote, PO, PI, invoice or payment). Reversible: rows are kept, just not shown.
  const HID = `(c.manual_hidden OR c.not_a_company AND NOT c.in_tally AND c.name NOT ILIKE 'unknown%'
      AND NOT EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND (
            EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id)
         OR EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id)
         OR EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id))))`;
  await db.query(`UPDATE clients c SET hidden = ${HID} WHERE c.hidden IS DISTINCT FROM ${HID}`);
  const done = async (k: string) => (await db.query("SELECT 1 FROM settings WHERE key=$1", [k])).rows.length > 0;
  if (!(await done("mig_admins_20261012"))) {
    await db.query("UPDATE app_users SET role='sales' WHERE role='admin' AND name NOT IN ('Mohit','Shilpi Goel')");
    await db.query("INSERT INTO settings (key,value) VALUES ('mig_admins_20261012','done')");
  }
  if (!(await done("mig_managers_20261012"))) {
    // combined names from the master sheet are not real people: unassign and remove them
    await db.query("UPDATE enquiries SET sales_manager_id=NULL WHERE sales_manager_id IN (SELECT id FROM app_users WHERE name LIKE '%/%')");
    await db.query("DELETE FROM app_users WHERE name LIKE '%/%'");
    await db.query("UPDATE app_users SET name='P R Sinha' WHERE name='P.R. Sinha'");
    for (const nm of ["Ashish Agrahari", "Sumit Goel"]) {
      await db.query("INSERT INTO app_users (name, role) SELECT $1::text,'sales' WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE lower(name)=lower($1::text))", [nm]);
    }
    await db.query("INSERT INTO settings (key,value) VALUES ('mig_managers_20261012','done')");
  }
  // keep documents in step with saved email attachments (idempotent, runs every start)
  await db.query(`
    INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
    SELECT m.enquiry_id, COALESCE(m.client_id, e.client_id),
           CASE WHEN a.kind <> 'other' THEN a.kind
                WHEN m.classification IN ('quotation','revised_quotation') THEN 'quote'
                WHEN m.classification = 'po' THEN 'po' WHEN m.classification = 'pi' THEN 'pi'
                WHEN m.classification = 'invoice' THEN 'invoice' WHEN m.classification = 'enquiry' THEN 'enquiry' ELSE 'other' END,
           a.filename, 'file:///' || replace(a.saved_path, '\\', '/'), a.email_key
    FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key LEFT JOIN enquiries e ON e.id = m.enquiry_id
    WHERE (m.enquiry_id IS NOT NULL OR m.client_id IS NOT NULL)
      AND COALESCE(a.size, 0) > 4000
      AND (a.kind <> 'other' OR a.filename ~* '\\.(pdf|dwg|dxf|docx?|xlsx?)$')
      AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id = a.email_key AND d.name = a.filename)`);

  if (!(await done("mig_undated_20261013"))) {
    // The first master import gave undated rows the import date (2026-10-12). Undated stays undated.
    await db.query("UPDATE enquiries SET enquiry_date=NULL WHERE legacy_ref LIKE 'master:%' AND enquiry_date = DATE '2026-10-12'");
    await db.query("INSERT INTO settings (key,value) VALUES ('mig_undated_20261013','done')");
  }
  if (!(await done("mig_neeraj_20261012"))) {
    const u = "(SELECT id FROM app_users WHERE lower(name)='neeraj choudhary')";
    await db.query(`UPDATE enquiries SET sales_manager_id=NULL WHERE sales_manager_id IN ${u}`);
    await db.query(`UPDATE quotes SET created_by=NULL WHERE created_by IN ${u}`);
    await db.query(`UPDATE quotes SET approved_by=NULL WHERE approved_by IN ${u}`);
    await db.query(`UPDATE activity SET by_user=NULL WHERE by_user IN ${u}`);
    await db.query("DELETE FROM app_users WHERE lower(name)='neeraj choudhary'");
    await db.query("INSERT INTO settings (key,value) VALUES ('mig_neeraj_20261012','done')");
  }
}

export async function seedIfEmpty(db: DbConnection | PGlite): Promise<void> {
  const c = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM units");
  if (c.rows[0].n > 0) return;

  await db.query(
    `INSERT INTO units (code, name, address, gst_no, email, phone) VALUES
     ('U1','Unit-1 Kheda (Gujarat)','Block No. 304, Village Chandana, Kheda-Dholka Road, Dist. Kheda - 387560 (Gujarat)','24ABNFA7944B1ZI','marketing@ashokarolls.com','+91-7905126582'),
     ('U2','Unit-2 Ghaziabad (UP)','Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad - 201007 (UP)','09ABNFA7944B1ZA','marketing@ashokarolls.com','+91-9810076795')`,
  );

  // Placeholder team: names seen on quotes/emails. Edit in Settings -> Team.
  await db.query(
    `INSERT INTO app_users (name, email, role) VALUES
     ('Mohit','mohit@ashokarolls.com','admin'),
     ('Manoj Gupta','manoj.gupta@ashokarolls.com','sales'),
     ('Shilpi Goel','','admin'),
     ('P R Sinha','','sales'),
     ('Ashish Agrahari','','sales'),
     ('Sumit Goel','','sales')`,
  );

  for (const r of RECOAT) {
    await db.query(
      `INSERT INTO rate_card (job_type, work_type, section, roll_type, coating, thickness, hardness, min_rate, std_rate, rate_unit, dia_from, dia_to, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      r as unknown[],
    );
  }

  // Rs/kg dropdown options (values seen in Mohit's 1234.xlsx). Rule to pick one comes later.
  for (const k of ["pipe", "shaft", "casting"]) {
    for (const v of [53, 60, 65, 70, 75, 80, 85, 90]) {
      await db.query("INSERT INTO steel_rates (kind,label,rs_per_kg) VALUES ($1,$2,$3)", [k, `Rs ${v}/kg`, v]);
    }
  }

  const defaults: [string, string][] = [
    ["margin_pct", "40"],
    ["gst_pct", "18"],
    ["quote_due_hours", "48"],
    ["quote_prefix_pattern", "ARLLP/{CLIENT}/{FY}/M"],
    ["quote_next_number", "1"],
    ["terms_validity", "15 Days from the date of quotation."],
    ["terms_delivery", "Within 20-25 Days from the date of receipt of confirmed order."],
    ["terms_rate", "Ex-Our Works, Kheda (Gujarat), Freight Extra."],
    ["terms_gst", "GST 18% Extra."],
    ["terms_payment", "50% advance with order, balance before dispatch."],
  ];
  for (const [k, v] of defaults) await db.query("INSERT INTO settings (key,value) VALUES ($1,$2)", [k, v]);
}
