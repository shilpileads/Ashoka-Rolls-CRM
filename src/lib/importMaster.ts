import ExcelJS from "exceljs";
import { getDb } from "./db";

// Imports the "Enquiry Journey" tab of the master Google Sheet (downloaded as .xlsx).
// Re-runnable: rows previously imported (legacy_ref = 'master:<row>') are replaced; app-created data is untouched.

type Cell = string | number | Date | null;

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

function cellValue(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return cellValue(o.result as ExcelJS.CellValue);
    if ("text" in o) return String(o.text);
    if ("richText" in o) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("hyperlink" in o) return String(o.hyperlink);
    return null;
  }
  return v as Cell;
}

const str = (v: Cell): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return s === "" ? null : s;
};
const num = (v: Cell): number | null => {
  if (v === null) return null;
  if (typeof v === "number") return v;
  const x = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(x) ? x : null;
};
const date = (v: Cell): string | null => {
  if (v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? null : new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export interface ImportResult { rows: number; clients: number; enquiries: number; quotes: number; pos: number; invoices: number; skipped: number; maxQuoteNo: number }

export async function importMaster(buf: Buffer): Promise<ImportResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Enquiry Journey") ?? wb.worksheets[0];
  if (!ws) throw new Error("No worksheet found");

  // header row = first row (within 6) that contains "Client Name"
  let headerRow = 3;
  for (let r = 1; r <= 6; r++) {
    const vals = ws.getRow(r).values as ExcelJS.CellValue[];
    if (vals.some((v) => norm(cellValue(v)) === "client name")) { headerRow = r; break; }
  }
  const headers: string[] = [];
  ws.getRow(headerRow).eachCell({ includeEmpty: true }, (c, i) => { headers[i] = norm(cellValue(c.value)); });
  const idx = (...names: string[]) => {
    for (const nm of names) {
      const i = headers.findIndex((h) => h === norm(nm));
      if (i > 0) return i;
    }
    for (const nm of names) {
      const i = headers.findIndex((h) => h && h.startsWith(norm(nm)));
      if (i > 0) return i;
    }
    return -1;
  };
  const C = {
    client: idx("Client Name"), clientId: idx("Client ID"), address: idx("Client Address"), state: idx("Client State"),
    industry: idx("Client Industry"), custType: idx("Customer Type"), market: idx("Market Type"), serviced: idx("Serviced From"),
    manager: idx("Sales Manager"), salutation: idx("Salutation"),
    c1n: idx("Contact 1 Name"), c1d: idx("Contact 1 Designation"), c1e: idx("Contact 1 Email"), c1p: idx("Contact 1 Phone"),
    c2n: idx("Contact 2 Name"), c2d: idx("Contact 2 Designation"), c2e: idx("Contact 2 Email"), c2p: idx("Contact 2 Phone"),
    c3n: idx("Contact 3 Name"), c3d: idx("Contact 3 Designation"), c3e: idx("Contact 3 Email"), c3p: idx("Contact 3 Phone"),
    enqNo: idx("Ashoka Enquiry No."), stage: idx("Enquiry Stage"), enqDate: idx("Enquiry Date"), source: idx("Source"),
    enqLink: idx("Enquiry Email Link"), enqType: idx("Enquiry Type"), jwType: idx("Jobwork Type"), section: idx("Section"),
    roller: idx("Roller Type"), coating: idx("Coating"), machine: idx("Machine / PM No."), position: idx("Roll Position"),
    qty: idx("Qty (Nos)"), drawNo: idx("Drawing No."), drawLink: idx("Drawing Link"), dia: idx("Dia (mm)"), fl: idx("FL (mm)"),
    camber: idx("Camber / Crown"), other: idx("Other Spec"), thick: idx("Coating Thickness"), hard: idx("Hardness"),
    repair: idx("Repair Work"), shellOd: idx("Shell Dia / OD"), shellThk: idx("Shell Thickness"), bearing: idx("Bearing No."),
    bearingC: idx("Bearing Centre"), shaftOd: idx("Shaft OD"), shaftLen: idx("Shaft Length"),
    missing: idx("Missing Details"), asked: idx("Details Asked From Customer"),
    quoteNo: idx("Quote No."), quoteDate: idx("Quote Date"), qUnit: idx("Quoted From Unit"), qPrice: idx("Price per Unit"),
    qAmount: idx("Amount (Rs)"), validity: idx("Validity"), delivery: idx("Delivery"), rateTerms: idx("Rate Terms"),
    payTerms: idx("Payment Terms"), gst: idx("GST %"), qPdf: idx("Quote PDF Link"), qMail: idx("Quote Email Link"),
    rqNo: idx("Revised Quote No."), rqDate: idx("Revised Quote Date"), rqPrice: idx("Revised Price per Unit"),
    rqAmount: idx("Revised Amount"), rqReason: idx("Revision Reason"), rqPdf: idx("Revised Quote PDF Link"),
    poNo: idx("PO / Job Order No."), poDate: idx("PO Date"), poType: idx("Order Type"), poValue: idx("PO Value"), poRgp: idx("RGP / Customer DC No."), poPdf: idx("PO PDF Link"),
    piNo: idx("PI No."), piDate: idx("PI Date"), piAmt: idx("PI Amount"), piAdv: idx("Advance Received"), piPdf: idx("PI PDF Link"),
    invNo: idx("Invoice No."), invDate: idx("Invoice Date"), invAmt: idx("Invoice Amount"), invLink: idx("Invoice Link"),
    payDate: idx("Payment Received Date"), payAmt: idx("Amount Received"),
    lost: idx("Lost / Regret Reason"), follow: idx("Next Follow-up Date"), remarks: idx("Remarks"),
    segment: idx("Client Segment"), folder: idx("Documents Folder"),
    hubOd: idx("Hub OD"), idMm: idx("ID (mm)"), oal: idx("Total Length / OAL"), shellMat: idx("Shell Material"),
    journal: idx("Journal / Gudgeon Type"), shaftMat: idx("Shaft Material"), dynBal: idx("Dynamic Balancing"), drilling: idx("Drilling / Grooving"),
  };
  if (C.client < 0) throw new Error('Could not find the "Client Name" column. Is this the Enquiry Journey tab?');

  const db = await getDb();
  const out: ImportResult = { rows: 0, clients: 0, enquiries: 0, quotes: 0, pos: 0, invoices: 0, skipped: 0, maxQuoteNo: 0 };

  await db.query("BEGIN");
  try {
    await db.query("DELETE FROM enquiries WHERE legacy_ref LIKE 'master:%'");
    const units = (await db.query<{ id: number; code: string }>("SELECT id, code FROM units")).rows;
    const unitFor = (t: string | null) => (t && /ahmed|kheda|gujarat|unit-?1/i.test(t) ? units.find((u) => u.code === "U1")?.id : t ? units.find((u) => u.code === "U2")?.id : units[0]?.id) ?? null;

    const clientIds = new Map<string, number>();
    const userIds = new Map<string, number>();
    const getUser = async (name0: string | null) => {
      if (!name0) return null;
      if (/[\/&,]/.test(name0)) return null; // "A / B" is not one person: leave unassigned, raw text stays in legacy_data
      const name = /^p\.?\s?r\.?\s+sinha$/i.test(name0.trim()) ? "P R Sinha" : name0.trim();
      const k = name.toLowerCase();
      if (userIds.has(k)) return userIds.get(k)!;
      const ex = (await db.query<{ id: number }>("SELECT id FROM app_users WHERE lower(name)=$1", [k])).rows[0];
      const id = ex?.id ?? (await db.query<{ id: number }>("INSERT INTO app_users (name, role) VALUES ($1,'sales') RETURNING id", [name])).rows[0].id;
      userIds.set(k, id);
      return id;
    };

    const g = (row: ExcelJS.Row, i: number): Cell => (i > 0 ? cellValue(row.getCell(i).value) : null);

    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cname0 = str(g(row, C.client));
      if (!cname0) { out.skipped++; continue; }
      out.rows++;

      const c1n = str(g(row, C.c1n)); const c1e = str(g(row, C.c1e));
      const cname = cname0.toUpperCase() === "UNKNOWN" ? `Unknown — ${c1n ?? c1e ?? "row " + r}` : cname0;

      let clientId = clientIds.get(cname.toLowerCase());
      if (!clientId) {
        const ex = (await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [cname])).rows[0];
        if (ex) clientId = ex.id;
        else {
          clientId = (await db.query<{ id: number }>(
            `INSERT INTO clients (client_code, name, address, state, industry, customer_type, market_type, serviced_from, segment, drive_folder_url)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
            [str(g(row, C.clientId)), cname, str(g(row, C.address)), str(g(row, C.state)), str(g(row, C.industry)), str(g(row, C.custType)),
             str(g(row, C.market)), str(g(row, C.serviced)), str(g(row, C.segment)), str(g(row, C.folder))])).rows[0].id;
          out.clients++;
        }
        clientIds.set(cname.toLowerCase(), clientId);
      }

      // contacts 1..3
      let primaryContact: number | null = null;
      const contacts: [Cell, Cell, Cell, Cell][] = [
        [g(row, C.c1n), g(row, C.c1d), g(row, C.c1e), g(row, C.c1p)],
        [g(row, C.c2n), g(row, C.c2d), g(row, C.c2e), g(row, C.c2p)],
        [g(row, C.c3n), g(row, C.c3d), g(row, C.c3e), g(row, C.c3p)],
      ];
      for (let i = 0; i < contacts.length; i++) {
        const [nm, ds, em, ph] = contacts[i].map(str);
        if (!nm && !em) continue;
        const ex = (await db.query<{ id: number }>(
          "SELECT id FROM contacts WHERE client_id=$1 AND (($2::text IS NOT NULL AND lower(email)=lower($2)) OR ($2::text IS NULL AND lower(name)=lower($3)))", [clientId, em, nm])).rows[0];
        const cid = ex?.id ?? (await db.query<{ id: number }>(
          "INSERT INTO contacts (client_id,name,designation,email,phone,salutation,is_primary) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [clientId, nm, ds, em, ph, i === 0 ? str(g(row, C.salutation)) : null, i === 0])).rows[0].id;
        if (i === 0) primaryContact = cid;
      }

      // does this row carry an enquiry?
      const enqDate = date(g(row, C.enqDate));
      const stageTxt = str(g(row, C.stage));
      const quoteNo = str(g(row, C.quoteNo)); const rqNo = str(g(row, C.rqNo));
      const poNo = str(g(row, C.poNo)); const piNo = str(g(row, C.piNo)); const invNo = str(g(row, C.invNo));
      const hasEnquiry = !!(enqDate || stageTxt || quoteNo || poNo || piNo || invNo || str(g(row, C.enqNo)));
      if (!hasEnquiry) continue;

      const qDate = date(g(row, C.quoteDate)); const rqDate = date(g(row, C.rqDate));
      const qPrice = num(g(row, C.qPrice)); const qAmount = num(g(row, C.qAmount));
      const rqPrice = num(g(row, C.rqPrice)); const rqAmount = num(g(row, C.rqAmount));
      const poValue = num(g(row, C.poValue)); const invAmt = num(g(row, C.invAmt)); const payAmt = num(g(row, C.payAmt));
      const lost = str(g(row, C.lost));
      const hasQuote = !!(quoteNo || str(g(row, C.qPdf)) || qPrice || qAmount);
      const hasRevised = !!(rqNo || str(g(row, C.rqPdf)) || rqPrice || rqAmount);
      const hasPO = !!(poNo || poValue || str(g(row, C.poPdf)));
      const hasPI = !!(piNo || num(g(row, C.piAmt)));
      const hasInv = !!(invNo || invAmt || str(g(row, C.invLink)));
      const hasPay = !!(date(g(row, C.payDate)) || payAmt);

      let stage = "enquiry";
      if (hasPay) stage = "paid"; else if (hasInv) stage = "invoiced"; else if (hasPI) stage = "pi"; else if (hasPO) stage = "po";
      else if (hasRevised) stage = "revised"; else if (hasQuote) stage = "quoted";
      if (lost || /lost|regret/i.test(stageTxt ?? "")) stage = "lost";
      const status = stage === "lost" ? "lost" : ["po", "pi", "invoiced", "paid"].includes(stage) ? "won" : "open";

      const typeRaw = norm(g(row, C.enqType));
      const enquiry_type = /new/.test(typeRaw) ? "new_roll" : /job/.test(typeRaw) ? "jobwork" : /mixed/.test(typeRaw) ? "mixed" : /spare/.test(typeRaw) ? "spares" : "jobwork";
      const jw = str(g(row, C.jwType));
      const mgr = await getUser(str(g(row, C.manager)));
      const ed = enqDate ?? qDate ?? date(g(row, C.poDate)) ?? null; // unknown stays unknown
      const enqNo = str(g(row, C.enqNo)) ?? `LEG-${String(r).padStart(5, "0")}`;
      const subject = [str(g(row, C.roller)), str(g(row, C.remarks))].filter(Boolean).join(" — ").slice(0, 300) || null;

      // keep every master column verbatim so nothing is lost in translation
      const raw: Record<string, string> = {};
      for (let i = 1; i < headers.length; i++) {
        if (!headers[i]) continue;
        const v = str(cellValue(row.getCell(i).value));
        if (v !== null) raw[headers[i]] = v;
      }
      const eid = (await db.query<{ id: number }>(
        `INSERT INTO enquiries (enquiry_no, client_id, contact_id, enquiry_date, received_at, source, email_link, enquiry_type, jobwork_types, subject,
                                stage, sales_manager_id, status, lost_reason, next_followup, missing_details, details_asked, remarks, legacy_ref, legacy_data)
         VALUES ($1,$2,$3,$4::date,COALESCE($4::date, now()),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15,$16,$17,$18,$20)
         ON CONFLICT (enquiry_no) DO UPDATE SET enquiry_no = EXCLUDED.enquiry_no || '-' || $19::text RETURNING id`,
        [enqNo, clientId, primaryContact, ed, str(g(row, C.source)), str(g(row, C.enqLink)), enquiry_type, jw, subject, stage, mgr, status, lost,
         date(g(row, C.follow)), str(g(row, C.missing)), str(g(row, C.asked)), str(g(row, C.remarks)), `master:${r}`, String(r), JSON.stringify(raw)])).rows[0].id;
      out.enquiries++;

      // roll line
      const rollType = str(g(row, C.roller)); const dia = num(g(row, C.dia)); const fl = num(g(row, C.fl));
      let rollId: number | null = null;
      if (rollType || dia || fl || str(g(row, C.coating))) {
        rollId = (await db.query<{ id: number }>(
          `INSERT INTO enquiry_rolls (enquiry_id, line_no, section, roll_type, coating, machine, position, qty, drawing_no, drawing_link, dia, fl, camber, other_spec,
                                       coating_thickness, hardness, repair_work, shell_od, shell_thk, bearing_no, bearing_centre, shaft_od, shaft_len,
                                       hub_od, id_mm, oal, shell_material, journal_type, shaft_material, dyn_balancing, drilling)
           VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30) RETURNING id`,
          [eid, str(g(row, C.section)), rollType, str(g(row, C.coating)), str(g(row, C.machine)), str(g(row, C.position)), Math.round(num(g(row, C.qty)) ?? 1) || 1,
           str(g(row, C.drawNo)), str(g(row, C.drawLink)), dia, fl, str(g(row, C.camber)), str(g(row, C.other)), str(g(row, C.thick)), str(g(row, C.hard)),
           str(g(row, C.repair)), num(g(row, C.shellOd)), num(g(row, C.shellThk)), str(g(row, C.bearing)), num(g(row, C.bearingC)),
           num(g(row, C.shaftOd)), num(g(row, C.shaftLen)), num(g(row, C.hubOd)), num(g(row, C.idMm)), num(g(row, C.oal)),
           str(g(row, C.shellMat)), str(g(row, C.journal)), str(g(row, C.shaftMat)), str(g(row, C.dynBal)), str(g(row, C.drilling))])).rows[0].id;
      }
      const qty = Math.round(num(g(row, C.qty)) ?? 1) || 1;
      const desc = [rollType, str(g(row, C.coating)) ? `with ${str(g(row, C.coating))} coating` : null, dia ? `Dia ${dia} X ${fl ?? ""} mm FL` : null].filter(Boolean).join(" ") || subject || "Item";

      const addQuote = async (no: string | null, d: string | null, price: number | null, amount: number | null, revision: number, pdf: string | null, mail: string | null, reason: string | null) => {
        const unit = price ?? (amount !== null ? amount / qty : 0);
        const sub = unit * qty;
        const qno = no ?? `UNNUMBERED-${r}`;
        const m = qno.match(/M(\d+)(?:-Q)?$/); if (m) out.maxQuoteNo = Math.max(out.maxQuoteNo, parseInt(m[1], 10));
        const q = (await db.query<{ id: number }>(
          `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, unit_id, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, pdf_url, email_link, revision_reason, sent_at)
           VALUES ($1,$2,$3,COALESCE($4::date, $5::date, current_date),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, COALESCE($4::date, $5::date)) ON CONFLICT (quote_no, revision) DO NOTHING RETURNING id`,
          [qno, eid, revision, d, ed, unitFor(str(g(row, C.qUnit))), "sent", sub, num(g(row, C.gst)) ?? 18, str(g(row, C.validity)), str(g(row, C.delivery)),
           str(g(row, C.rateTerms)), str(g(row, C.payTerms)), pdf, mail, reason])).rows[0];
        if (q) {
          await db.query("INSERT INTO quote_lines (quote_id,line_no,roll_id,description,qty,unit_price) VALUES ($1,1,$2,$3,$4,$5)", [q.id, rollId, desc, qty, unit]);
          out.quotes++;
        }
      };
      if (hasQuote) await addQuote(quoteNo, qDate, qPrice, qAmount, 0, str(g(row, C.qPdf)), str(g(row, C.qMail)), null);
      if (hasRevised) await addQuote(rqNo ?? quoteNo, rqDate, rqPrice, rqAmount, 1, str(g(row, C.rqPdf)), null, str(g(row, C.rqReason)));

      if (hasPO) {
        await db.query("INSERT INTO purchase_orders (enquiry_id,po_no,po_date,order_type,value,rgp_dc_no,pdf_url) VALUES ($1,$2,$3::date,$4,$5,$6,$7)",
          [eid, poNo, date(g(row, C.poDate)), str(g(row, C.poType)), poValue ?? num(g(row, C.qAmount)), str(g(row, C.poRgp)), str(g(row, C.poPdf))]);
        out.pos++;
      }
      if (hasPI) await db.query("INSERT INTO proforma_invoices (enquiry_id,pi_no,pi_date,amount,advance_received,pdf_url) VALUES ($1,$2,$3::date,$4,$5,$6)",
        [eid, piNo, date(g(row, C.piDate)), num(g(row, C.piAmt)), num(g(row, C.piAdv)), str(g(row, C.piPdf))]);
      let invId: number | null = null;
      if (hasInv) {
        invId = (await db.query<{ id: number }>("INSERT INTO invoices (enquiry_id,invoice_no,invoice_date,amount,pdf_url) VALUES ($1,$2,$3::date,$4,$5) RETURNING id",
          [eid, invNo, date(g(row, C.invDate)), invAmt, str(g(row, C.invLink))])).rows[0].id;
        out.invoices++;
      }
      if (hasPay) await db.query("INSERT INTO payments (enquiry_id,invoice_id,paid_on,amount) VALUES ($1,$2,$3::date,$4)", [eid, invId, date(g(row, C.payDate)), payAmt]);

      for (const [kind, link] of [["enquiry", str(g(row, C.enqLink))], ["drawing", str(g(row, C.drawLink))]] as const) {
        if (link) await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,$3,$4,$5)", [eid, clientId, kind, kind, link]);
      }
    }

    if (out.maxQuoteNo > 0) {
      await db.query("INSERT INTO settings (key,value) VALUES ('quote_next_number',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [String(out.maxQuoteNo + 1)]);
    }
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
  return out;
}
