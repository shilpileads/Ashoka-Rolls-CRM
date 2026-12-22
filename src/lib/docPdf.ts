import { amountOf, payRows } from "./amount";
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { one, query } from "./db";
import { BANK, inWords, totals } from "./docs";
import type { PiDocState } from "./piDoc";
import { piFileName } from "./piMail";
import { safeAttachmentPath } from "./files";
import { storeGeneratedPdf } from "./drivePdf";

const money = (v: number, cur = "INR") => (cur === "INR" ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
// the built-in PDF font cannot draw arrows and a few other symbols
const clean = (t: string) => t.replace(/→/g, "to").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const dmy = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, ".") : "");

function start() {
  const doc = new PDFDocument({ size: "A4", margin: 36 });
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  return { doc, done };
}

function letterhead(doc: PDFKit.PDFDocument) {
  const logo = path.resolve(process.cwd(), "public", "logo.jpg");
  if (fs.existsSync(logo)) doc.image(logo, 36, 30, { height: 44 });
  doc.fillColor("#444").font("Helvetica-Bold").fontSize(9).text("GHAZIABAD / AHMEDABAD", 300, 30, { width: 259, align: "right" });
  doc.font("Helvetica").fontSize(8).text("MANUFACTURERS OF ALL KINDS OF PRINTING AND INDUSTRIAL ROLLS", 300, doc.y, { width: 259, align: "right" });
  doc.text("Works (Unit-1): Block No. 304, Village Chandana, Kheda-Dholka Road, Dist. Kheda 387560 (Gujarat)", 300, doc.y + 2, { width: 259, align: "right" });
  doc.text("Head Office & Works (Unit-2): Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)", 300, doc.y + 1, { width: 259, align: "right" });
  doc.moveTo(36, 100).lineTo(559, 100).lineWidth(1.5).strokeColor("#d71920").stroke();
  doc.fillColor("#000");
}

function footer(doc: PDFKit.PDFDocument, unit: { address: string; gst_no: string; email: string | null; phone: string | null } | undefined) {
  doc.page.margins.bottom = 0; // the footer sits below the normal margin; without this it spills onto a second page
  doc.fontSize(8).fillColor("#444");
  doc.text(`Ashoka Rolls LLP · GST No. ${unit?.gst_no ?? ""}`, 36, 772, { width: 523, align: "center" });
  doc.text(`${unit?.address ?? ""} · E-mail: ${unit?.email ?? "marketing@ashokarolls.com"} · www.ashokarolls.com · Phone: ${unit?.phone ?? ""}`, 36, doc.y, { width: 523, align: "center" });
}

interface Row { desc: string; hsn?: string | null; qty: number; rate: number; per: string }
function table(doc: PDFKit.PDFDocument, rows: Row[], cur: string, withHsn: boolean) {
  const x0 = 36, W = [30, withHsn ? 230 : 280, withHsn ? 55 : 0, 55, 70, 40, 78].filter((w, i) => (i === 2 ? withHsn : true));
  const heads = ["Sr.", "Particulars", ...(withHsn ? ["HSN"] : []), "Qty", `Rate (${cur === "INR" ? "Rs." : cur})`, "Per", `Amount (${cur === "INR" ? "Rs." : cur})`];
  let y = doc.y + 6; const total = W.reduce((a, b) => a + b, 0);
  const cell = (cols: string[], yy: number, h: number, bold = false) => { let x = x0; doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8.5); cols.forEach((t, i) => { doc.text(clean(t), x + 3, yy + 3, { width: W[i] - 6, align: i === 1 ? "left" : i >= cols.length - 3 ? "right" : "left" }); x += W[i]; }); doc.rect(x0, yy, total, h).strokeColor("#888").lineWidth(0.5).stroke(); x = x0; for (let i = 0; i < W.length - 1; i++) { x += W[i]; doc.moveTo(x, yy).lineTo(x, yy + h).stroke(); } };
  doc.rect(x0, y, total, 18).fill("#f1f1f1").fillColor("#000"); cell(heads, y, 18, true); y += 18;
  rows.forEach((r, i) => {
    const amt = r.qty * r.rate; const descH = doc.font("Helvetica").fontSize(8.5).heightOfString(clean(r.desc), { width: W[1] - 6 }); const h = Math.max(22, descH + 8);
    if (y + h > 700) { doc.addPage(); letterhead(doc); y = 112; }
    cell([String(i + 1), r.desc, ...(withHsn ? [r.hsn ?? ""] : []), Number.isInteger(r.qty) ? String(r.qty) : String(r.qty), money(r.rate, cur), r.per, money(amt, cur)], y, h); y += h;
  });
  doc.y = y;
}

export async function piPdf(id: number): Promise<{ filename: string; buffer: Buffer } | null> {
  const p = await one<Record<string, any>>(
    `SELECT pi.*, pi.pi_date::text AS d, pi.po_date::text AS pod, COALESCE(NULLIF(pi.bill_to_name,''), c.name) AS client, c.id AS client_id, c.address AS caddr, c.city, c.state, c.gst_no AS cgst, u.address AS uaddr, u.gst_no AS ugst, u.email AS uemail, u.phone AS uphone
     FROM proforma_invoices pi JOIN enquiries e ON e.id=pi.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN units u ON u.id=pi.unit_id WHERE pi.id=$1`, [id]);
  if (!p) return null;
  let editedPdf: { filename: string; buffer: Buffer } | null = null;
  if (p.doc_json) { try { editedPdf = await piDocPdf(p, id); } catch { /* the old layout below */ } }
  if (editedPdf) {
    await storeGeneratedPdf("pi", id, Number(p.client_id), editedPdf.filename, editedPdf.buffer);
    return editedPdf;
  }
  // uploaded and never edited here: the original file itself goes out
  if (p.source === "uploaded" && p.pdf_url) {
    const own = safeAttachmentPath(String(p.pdf_url).replace(/^file:\/+/i, ""));
    if (own && /\.pdf$/i.test(own) && fs.existsSync(own)) return { filename: piFileName({ company: String(p.client ?? ""), revision: Number(p.revision) || 0, pi_no: String(p.pi_no ?? id), d: String(p.d ?? "") }), buffer: fs.readFileSync(own) };
  }
  const lines = await query<{ description: string; qty: number; rate: number; per: string; hsn: string | null }>("SELECT description, qty, rate, per, hsn FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [id]);
  const cur = p.currency ?? "INR"; const exp = cur !== "INR";
  const interstate = false; const t = totals(lines.map((l) => ({ qty: l.qty, rate: l.rate })), 0, exp ? 0 : p.gst_pct ?? 18, interstate);
  const grand = exp ? t.basic : t.basic + t.basic * (p.gst_pct ?? 18) / 100;
  const { doc, done } = start(); letterhead(doc);
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#000").text(exp ? "PROFORMA INVOICE" : "Pro-Forma Invoice", 36, 110, { align: "center", width: 523 });
  doc.font("Helvetica").fontSize(9.5); const top = 134;
  doc.font("Helvetica-Bold").text(`M/s. ${p.client}`, 36, top, { width: 300 }); doc.font("Helvetica").fillColor("#444").text([p.caddr, p.city, p.state].filter(Boolean).join(", "), 36, doc.y, { width: 300 }); doc.fillColor("#000");
  if (p.attn) doc.text(`Kind Attn.: ${p.attn}`, 36, doc.y + 2);
  const left = doc.y;
  doc.text(`P.I. No.: ${p.pi_no ?? ""}${Number(p.revision) > 0 ? ` (Rev ${p.revision})` : ""}`, 340, top, { width: 219, align: "right" }); doc.text(`Dated: ${dmy(p.d)}`, 340, doc.y, { width: 219, align: "right" });
  if (p.po_ref) doc.text(`P.O. No./Date: ${p.po_ref}${p.pod ? ` Dated: ${dmy(p.pod)}` : ""}`, 340, doc.y, { width: 219, align: "right" });
  doc.y = Math.max(left, doc.y) + 8;
  table(doc, lines.map((l) => ({ desc: l.description, qty: l.qty, rate: l.rate, per: l.per ?? "Each", hsn: l.hsn })), cur, false);
  let y = doc.y + 6; const yWords = y; doc.font("Helvetica-Bold").fontSize(9.5);
  const right = (label: string, v: string) => { doc.text(label, 340, y, { width: 130, align: "right" }); doc.text(v, 474, y, { width: 85, align: "right" }); y += 15; };
  right("Total", money(t.basic, cur));
  if (!exp) right(`GST @ ${p.gst_pct ?? 18}%`, money(t.basic * (p.gst_pct ?? 18) / 100, cur));
  right("Grand Total", money(grand, cur));
  for (const [label, v] of payRows(grand, p.advance_due ?? 0, 0)) right(label, money(v, cur));
  doc.font("Helvetica").fontSize(8.5).text(`${cur === "INR" ? "Rupees" : cur} ${inWords(grand)} only`, 36, yWords, { width: 290 });
  y = Math.max(y, doc.y) + 8;
  doc.font("Helvetica-Bold").fontSize(9).text("Bank Details", 36, y); doc.font("Helvetica").fontSize(8.5);
  doc.text(`Beneficiary: ${BANK.beneficiary}`, 36, doc.y).text(`BANK NAME: ${BANK.name}, ${BANK.branch}`, 36, doc.y).text(`ADDRESS: ${BANK.address}`, 36, doc.y).text(`ACCOUNT NO: ${BANK.account}`, 36, doc.y).text(`IFSC CODE: ${BANK.ifsc}${exp ? ` · SWIFT: ${BANK.swift}` : ""}`, 36, doc.y);
  if (p.terms) { doc.moveDown(0.5).font("Helvetica-Bold").text("Terms & Conditions", 36, doc.y).font("Helvetica").text(String(p.terms), 36, doc.y, { width: 360 }); }
  doc.font("Helvetica").text("For, Ashoka Rolls LLP", 380, 690, { width: 179, align: "right" }); doc.text("Director / Authorized Signatory", 380, 730, { width: 179, align: "right" });
  footer(doc, { address: p.uaddr ?? "", gst_no: p.ugst ?? "", email: p.uemail, phone: p.uphone });
  doc.end();
  const generated = { filename: piFileName({ company: String(p.client ?? ""), revision: Number(p.revision) || 0, pi_no: String(p.pi_no ?? id), d: String(p.d ?? "") }), buffer: await done };
  await storeGeneratedPdf("pi", id, Number(p.client_id), generated.filename, generated.buffer);
  return generated;
}

export async function invoicePdf(id: number): Promise<{ filename: string; buffer: Buffer } | null> {
  const v = await one<Record<string, any>>(
    `SELECT i.*, i.invoice_date::text AS d, i.po_date::text AS pod, COALESCE(NULLIF(i.bill_to_name,''), c.name) AS client, c.id AS client_id, c.address AS caddr, c.city, c.state, c.gst_no AS cgst, u.address AS uaddr, u.gst_no AS ugst, u.email AS uemail, u.phone AS uphone
     FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN units u ON u.id=i.unit_id WHERE i.id=$1`, [id]);
  if (!v) return null;
  const lines = await query<{ description: string; hsn: string | null; qty: number; rate: number; per: string }>("SELECT description, hsn, qty, rate, per FROM invoice_lines WHERE invoice_id=$1 ORDER BY line_no", [id]);
  const t = totals(lines.map((l) => ({ qty: l.qty, rate: l.rate })), v.other_charges ?? 0, v.gst_pct ?? 18, !!v.interstate);
  const { doc, done } = start(); letterhead(doc);
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#000").text("TAX INVOICE", 36, 110, { align: "center", width: 523 });
  doc.font("Helvetica").fontSize(9.5); const top = 134;
  doc.font("Helvetica-Bold").text("Buyer (Bill to / Ship to)", 36, top, { width: 300 }); doc.text(`M/s. ${v.client}`, 36, doc.y, { width: 300 });
  doc.font("Helvetica").fillColor("#444").text([v.caddr, v.city, v.state].filter(Boolean).join(", "), 36, doc.y, { width: 300 }); doc.fillColor("#000");
  if (v.cgst) doc.text(`GSTIN: ${v.cgst}`, 36, doc.y + 2);
  doc.text(`Place of supply: ${v.place_of_supply ?? v.state ?? ""}`, 36, doc.y);
  const left = doc.y;
  doc.text(`Invoice No.: ${v.invoice_no ?? ""}`, 340, top, { width: 219, align: "right" }); doc.text(`Dated: ${dmy(v.d)}`, 340, doc.y, { width: 219, align: "right" });
  if (v.po_ref) doc.text(`Buyer's Order No./Date: ${v.po_ref}${v.pod ? ` / ${dmy(v.pod)}` : ""}`, 340, doc.y, { width: 219, align: "right" });
  if (v.challan_ref) doc.text(`Challan: ${v.challan_ref}`, 340, doc.y, { width: 219, align: "right" });
  doc.text(`Supplier GSTIN: ${v.ugst ?? ""}`, 340, doc.y, { width: 219, align: "right" });
  doc.y = Math.max(left, doc.y) + 8;
  table(doc, lines.map((l) => ({ desc: l.description, qty: l.qty, rate: l.rate, per: l.per ?? "Nos", hsn: l.hsn })), "INR", true);
  let y = doc.y + 6; doc.font("Helvetica-Bold").fontSize(9.5);
  const right = (label: string, val: string) => { doc.text(label, 320, y, { width: 150, align: "right" }); doc.text(val, 474, y, { width: 85, align: "right" }); y += 14; };
  right("Basic amount", money(t.basic));
  if (v.other_charges) right(`${v.other_label ?? "Packing / freight"}`, money(v.other_charges));
  if (v.interstate) right(`IGST (${v.gst_pct}%)`, money(t.igst)); else { right(`CGST (${(v.gst_pct ?? 18) / 2}%)`, money(t.cgst)); right(`SGST (${(v.gst_pct ?? 18) / 2}%)`, money(t.sgst)); }
  if (Math.abs(t.roundOff) > 0.004) right("Round off", money(t.roundOff));
  right("Grand Total", money(t.grand));
  doc.font("Helvetica").fontSize(8.5).text(`Amount in words: Rupees ${inWords(t.grand)} only`, 36, y + 2, { width: 523 });
  y = doc.y + 8;
  doc.font("Helvetica-Bold").fontSize(9).text("Bank Details", 36, y); doc.font("Helvetica").fontSize(8.5);
  doc.text(`BANK NAME: ${BANK.name}, ${BANK.branch}`, 36, doc.y).text(`ACCOUNT NO: ${BANK.account} · IFSC: ${BANK.ifsc}`, 36, doc.y);
  doc.moveDown(0.4).text("Declaration: We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct.", 36, doc.y, { width: 330 });
  doc.text("For, Ashoka Rolls LLP", 380, 690, { width: 179, align: "right" }); doc.text("Authorized Signatory", 380, 730, { width: 179, align: "right" });
  footer(doc, { address: v.uaddr ?? "", gst_no: v.ugst ?? "", email: v.uemail, phone: v.uphone });
  doc.end();
  const generated = { filename: `Invoice ${String(v.invoice_no ?? id).replace(/[\\/]/g, "-")}.pdf`, buffer: await done };
  await storeGeneratedPdf("invoice", id, Number(v.client_id), generated.filename, generated.buffer);
  return generated;
}

/** A PI kept as a document, printed in the layout of the original PIs (the way the uploaded ones look): emblem and name on top; one ruled form below with the "M/s." block and the
 *  P.I. No. / Dated / Challan No./Date list, the lines table, the bank details beside the totals, and the note; "For, Ashoka Rolls LLP"; and the red and green footer.
 *  Every box, line and piece of text is as the person laid it out. */
async function piDocPdf(p: Record<string, any>, id: number): Promise<{ filename: string; buffer: Buffer }> {
  const d = JSON.parse(p.doc_json) as PiDocState;
  const cur = d.currency || "INR", exp = cur !== "INR";
  const num = (v: unknown) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
  const basic = d.lines.filter((l) => l.kind === "item").reduce((a, l) => a + num(l.qty) * num(l.rate), 0);
  const gstPct = exp ? 0 : num(d.gstPct);
  const gst = basic * gstPct / 100, grand = basic + gst, adv = amountOf(d.advanceDue, grand), got = num(p.advance_received) || amountOf(d.advanceReceived, grand);
  const RED = "#b5121b", GREEN = "#1f9d55";
  const L = 32, R = 564, W = R - L;
  const doc = new PDFDocument({ size: "A4", margin: 0 });
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const own = String(p.uaddr ?? "").trim() && !/ghaziabad/i.test(String(p.uaddr)) ? String(p.uaddr).trim() : "";
  const addrLines = own ? [own] : ["Plot No. 11, Site-2, Industrial Area,", "Mohan Nagar, Ghaziabad-201007 (UP)"];
  const header = () => {
    const logo = path.resolve(process.cwd(), "public", "logo.jpg");
    if (fs.existsSync(logo)) { doc.save(); doc.rect(36, 29, 88, 66).clip(); doc.image(logo, 36, 29, { height: 66 }); doc.restore(); }
    doc.font("Times-Roman").fontSize(9).fillColor("#000").text(`GST No. ${p.ugst ?? ""}`, 300, 18, { width: 203, align: "right", lineBreak: false });
    doc.font("Times-Bold").fontSize(18).fillColor(RED).text("Ashoka Rolls LLP", 142, 41, { lineBreak: false });
    doc.font("Times-Roman").fontSize(11).fillColor("#222");
    let ay = 59; for (const a of addrLines) { doc.text(a, 142, ay, { width: 415, lineBreak: false }); ay += 13; }
    doc.text(`E-Mail- ${p.uemail ?? "marketing@ashokarolls.com"}, Website – www. ashokarolls.com`, 142, ay, { width: 415, lineBreak: false });
    doc.fillColor("#000");
  };
  const footerBlock = () => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor(RED).text("Ghaziabad /Ahmedabad", L, 772, { width: W, align: "center", lineBreak: false });
    doc.font("Helvetica").fontSize(9.5).fillColor(GREEN).text("MANUFACTURERS OF ALL KINDS OF INDUSTRIAL AND PRINTING ROLLERS.", L, 782, { width: W, align: "center", lineBreak: false });
    doc.fontSize(7.5).fillColor("#000").text("Works (Unit-1) :- Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)", L, 795, { width: W, align: "center", lineBreak: false });
    doc.text("Head Office & Works (Unit-2) :- Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)", L, 804, { width: W, align: "center", lineBreak: false });
  };
  let y = 128;
  const newPage = () => { footerBlock(); doc.addPage(); header(); y = 128; };
  const ensure = (h: number) => { if (y + h > 745) newPage(); };
  doc.lineWidth(0.8).strokeColor("#000");
  const box = (yy: number, h: number) => { doc.lineWidth(0.8).strokeColor("#000").rect(L, yy, W, h).stroke(); };
  const lineH = (t: string, font: string, size: number, width: number, gap = 0) => doc.font(font).fontSize(size).heightOfString(clean(t) || " ", { width, lineGap: gap });
  /** text typed by hand (a heading, an option, a remark): a full-width ruled row */
  const wideRow = (text: string, font: string, color = "#000") => {
    const h = lineH(text, font, 11, W - 12) + 12; ensure(h);
    box(y, h); doc.font(font).fontSize(11).fillColor(color).text(clean(text), L + 6, y + 6, { width: W - 12 }); y += h;
  };
  const above = (at: string) => { for (const b of d.blocks ?? []) if (b.at === at && String(b.text ?? "").trim()) { const h = lineH(b.text, "Helvetica", 10.5, W) + 6; ensure(h); doc.font("Helvetica").fontSize(10.5).fillColor("#000").text(clean(b.text), L, y + 2, { width: W }); y += h; } };
  const inside = (at: string) => { for (const b of d.blocks ?? []) if (b.at === at && String(b.text ?? "").trim()) wideRow(b.text, "Helvetica"); };

  header();
  doc.font("Times-Bold").fontSize(12).fillColor("#000").text(exp ? "Proforma Invoice" : "Pro-Forma Invoice", L, 112, { width: W, align: "center", lineBreak: false });
  y = 131;
  above("top");

  // the first block: who it is for on the left, the P.I. No. / Dated / Challan No./Date list on the right
  const LX = L + 6, ADDR_W = 214, LAB_X = 261, VAL_X = 367.5, VAL_W = R - 6 - VAL_X;
  const rows: [string, string][] = [["P.I. No.", (d.piNo || "") + (Number(p.revision) > 0 ? ` (Rev ${p.revision})` : "")], ["Dated", dmy(d.date)], ["Challan No./Date", d.challan || ""]];
  if (d.poRef) rows.push(["P.O. No./Date", [d.poRef, d.poDate ? dmy(d.poDate) : ""].filter(Boolean).join("   ")]);
  // a long value (the number with "(Rev 1)") is made a little smaller instead of being broken over two lines
  const valSize = (v: string) => { let s = 11; doc.font("Helvetica"); while (s > 9 && doc.fontSize(s).widthOfString(clean(v)) > VAL_W) s -= 0.5; return s; };
  const rowH = rows.map(([, v]) => Math.max(15, lineH(v, "Helvetica", valSize(v), VAL_W) + 3));
  const rightH = rowH.reduce((a, b) => a + b, 0) + 9;
  const nameH = lineH(`M/s. ${d.client || ""}`, "Times-Bold", 14, LAB_X - LX - 8);
  const addrH = lineH(d.address || "", "Helvetica-Bold", 9, ADDR_W, 4);
  const attnH = d.attn ? lineH(`Kind Attn.: ${d.attn}`, "Helvetica-Bold", 9, ADDR_W, 4) + 3 : 0;
  const leftH = 8 + nameH + 6 + addrH + attnH + 8;
  const top1 = Math.max(52, leftH, rightH);
  ensure(top1 + 60);
  box(y, top1);
  doc.font("Times-Bold").fontSize(14).fillColor("#000").text(`M/s. ${clean(d.client || "")}`, LX, y + 8, { width: LAB_X - LX - 8 });
  let ly = doc.y + 6;
  doc.font("Helvetica-Bold").fontSize(9).text(clean(d.address || ""), LX, ly, { width: ADDR_W, lineGap: 4 }); ly = doc.y + 3;
  if (d.attn) doc.font("Helvetica-Bold").fontSize(9).text(`Kind Attn.: ${clean(d.attn)}`, LX, ly, { width: ADDR_W, lineGap: 4 });
  let ry = y + 6;
  rows.forEach(([lab, val], i) => {
    doc.font("Helvetica").fontSize(11).fillColor(GREEN).text(lab, LAB_X, ry, { lineBreak: false });
    doc.fillColor("#000").fontSize(valSize(val)).text(clean(val), VAL_X, ry + (11 - valSize(val)) / 2, { width: VAL_W, lineGap: 0 });
    ry += rowH[i];
  });
  y += top1;

  // the lines
  const CX = [L, 74, 297.5, 361, 462.5, R];             // the column edges
  const heads = ["S.No.", "Particulars", "Quantity", `Rate (${exp ? cur : "Rs."})`, `Amount (${exp ? cur : "Rs."})`];
  const vlines = (yy: number, h: number) => { doc.lineWidth(0.8).strokeColor("#000"); for (let i = 1; i < CX.length - 1; i++) doc.moveTo(CX[i], yy).lineTo(CX[i], yy + h).stroke(); };
  const tableHead = () => { box(y, 21); vlines(y, 21); doc.font("Helvetica-Bold").fontSize(11).fillColor(GREEN); heads.forEach((t, i) => doc.text(t, CX[i] + 6, y + 5.5, { width: CX[i + 1] - CX[i] - 8, lineBreak: false })); y += 21; };
  tableHead();
  let n = 0;
  const qtyText = (q: string) => { const s = String(q ?? "").trim(); return /^\d$/.test(s) ? `0${s}` : s; };
  for (const l of d.lines) {
    if (l.kind === "text") { if (String(l.desc ?? "").trim()) wideRow(l.desc, "Helvetica-Bold"); continue; }
    n++;
    const amt = num(l.qty) * num(l.rate);
    const h = Math.max(36, lineH(l.desc || "", "Helvetica-Bold", 11, CX[2] - CX[1] - 12, 3.4) + 16);
    if (y + h > 745) { newPage(); tableHead(); }
    box(y, h); vlines(y, h);
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#000");
    doc.text(`${n}.`, CX[0] + 6, y + 9, { lineBreak: false });
    doc.text(clean(l.desc || ""), CX[1] + 6, y + 9, { width: CX[2] - CX[1] - 12, lineGap: 3.4 });
    doc.text(qtyText(l.qty), CX[2], y + 9, { width: CX[3] - CX[2], align: "center", lineBreak: false });
    doc.text(`${money(num(l.rate), cur)}/-`, CX[3], y + 9, { width: CX[4] - CX[3], align: "center", lineBreak: false });
    doc.text(money(amt, cur), CX[4], y + 9, { width: CX[5] - CX[4] - 7, align: "right", lineBreak: false });
    y += h;
  }
  inside("table");

  // the bank details on the left, the totals on the right
  const totals: [string, string, boolean][] = [["Total", money(basic, cur), false]];
  if (!exp) {
    if (d.tax === "CGST+SGST") { totals.push([`CGST @ ${gstPct / 2}%`, money(gst / 2, cur), false], [`SGST @ ${gstPct / 2}%`, money(gst / 2, cur), false]); }
    else totals.push([`IGST @ ${gstPct}%`, money(gst, cur), false]);
  }
  totals.push(["Grand Total", money(grand, cur), true]);
  for (const [label, v] of payRows(grand, adv, got)) totals.push([label, money(v, cur), false]);
  const bankLines = String(d.bank ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  const BX = 324;                                         // where the totals start
  const bankH = 29 + bankLines.reduce((a, s) => a + 14 * Math.max(1, Math.ceil(doc.font("Helvetica").fontSize(10).widthOfString(clean(s)) / (BX - LX - 8))), 0);
  // how the advance came: paid by, reference, date
  const came = got > 0 ? [p.advance_by || d.receivedBy, (p.advance_ref || d.receivedRef) ? `Ref. ${p.advance_ref || d.receivedRef}` : "", d.receivedOn ? `on ${String(d.receivedOn).split("-").reverse().join(".")}` : ""].filter(Boolean).join(", ") : "";
  const secH = Math.max(bankH, totals.length * 19 + 8 + (came ? 26 : 0));
  ensure(secH + 30);
  box(y, secH); doc.moveTo(BX, y).lineTo(BX, y + secH).stroke();
  doc.font("Helvetica-Bold").fontSize(11).fillColor(GREEN).text("Bank Details", LX, y + 4, { lineBreak: false });
  let by = y + 23; doc.fillColor("#000");
  for (const s of bankLines) {
    const m = /^(.*?)(\s*:\s*)(.*)$/.exec(clean(s));
    if (m) { doc.font("Helvetica-Bold").fontSize(10).text(m[1], LX, by, { continued: true, width: BX - LX - 8 }); doc.font("Helvetica").text(`${m[2]}${m[3]}`); }
    else doc.font("Helvetica").fontSize(10).text(clean(s), LX, by, { width: BX - LX - 8 });
    by = doc.y + 3.5;
  }
  let ty = y + 8;
  totals.forEach(([lab, val, bold], i) => {
    if (bold && i > 0) doc.lineWidth(0.6).strokeColor("#000").moveTo(BX + 6, ty - 3.5).lineTo(R - 5, ty - 3.5).stroke();
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(11).fillColor("#000");
    doc.text(lab, BX, ty, { width: 451 - BX, align: "right", lineBreak: false });
    doc.text(val, 460, ty, { width: R - 11 - 460, align: "right", lineBreak: false });
    ty += 19;
  });
  if (came) doc.font("Helvetica").fontSize(8.5).text(clean(`Advance received: ${came}`), BX + 6, ty, { width: R - 11 - BX - 6, align: "right", height: 24 });
  y += secH;
  inside("bank");

  // the note, then the terms
  if (String(d.note ?? "").trim()) { const t = clean(d.note); const h = lineH(`Note :- ${t}`, "Helvetica", 11, W - 12) + 12; ensure(h); box(y, h); doc.font("Helvetica-Bold").fontSize(11).fillColor("#000").text("Note :- ", LX, y + 6, { continued: true, width: W - 12 }); doc.font("Helvetica").text(t); y += h; }
  if (String(d.terms ?? "").trim()) { const t = clean(d.terms); const h = lineH(`Terms & Conditions: ${t}`, "Helvetica", 11, W - 12) + 12; ensure(h); box(y, h); doc.font("Helvetica-Bold").fontSize(11).fillColor(GREEN).text("Terms & Conditions: ", LX, y + 6, { continued: true, width: W - 12 }); doc.font("Helvetica").fillColor("#000").text(t); y += h; }
  inside("end");
  ensure(50);
  doc.font("Helvetica").fontSize(11).fillColor("#000").text("For, ", L, y + 15, { continued: true, lineBreak: false }).font("Helvetica-Bold").text("Ashoka Rolls LLP", { lineBreak: false });
  footerBlock();
  doc.end();
  return { filename: piFileName({ company: String(p.client ?? d.client ?? ""), revision: Number(p.revision) || 0, pi_no: String(d.piNo || p.pi_no || id), d: String(p.d ?? d.date) }), buffer: await done };
}
