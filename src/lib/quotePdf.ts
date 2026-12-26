import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { one, query } from "./db";
import { ensureQuoteExtras } from "./quoteExtras";
import { sentQuoteFile } from "./quoteSentFile";
import { usdFmt } from "./currency";
import { printLines } from "./quoteLines";

const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, ".");
const RED = "#b5121b", GREEN = "#1f9d55";

/** The quotation as it has always gone out: letterhead, boxed To / No. / Date, the S. No. table, Terms (GST 18% Extra, never added to the price), sign-off, footer. */
export async function quotePdf(id: number): Promise<{ filename: string; buffer: Buffer } | null> {
  // a quotation made outside the app goes out exactly as it was made: its own PDF file, never a rebuilt copy
  const sent = await sentQuoteFile(id);
  if (sent) return sent;
  await ensureQuoteExtras();
  const q = await one<Record<string, string | number | null>>(
    `SELECT q.quote_no, q.revision, q.quote_date::text AS quote_date, q.attn, q.salutation, q.gst_pct::float8 AS gst_pct,
            q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms, q.intro_text, q.closing_text, q.free_blocks, q.more_sales,
            u.address AS unit_address, u.gst_no AS unit_gst, u.email AS unit_email,
            COALESCE(NULLIF(q.bill_to_name,''), c.name) AS client_name, c.city, c.state, q.bill_to_place, q.show_total, q.mfg, q.gst_terms, COALESCE(NULLIF(q.sales_name,''), m.name) AS mgr_name, COALESCE(NULLIF(q.sales_phone,''), m.phone) AS mgr_phone, (SELECT u.title FROM app_users u WHERE lower(u.name)=lower(COALESCE(NULLIF(q.sales_name,''), m.name)) LIMIT 1) AS mgr_title
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN units u ON u.id=q.unit_id LEFT JOIN app_users m ON m.id=e.sales_manager_id WHERE q.id=$1`, [id]);
  if (!q) return null;
  const lines = await printLines(id);
  const usd = !!lines[0]?.usd;
  const money = (v: number) => (usd ? usdFmt(v) : `${inr(v)}/-`);
  // an export quotation prints a GST line only when one was ticked
  const gstLine = (q.gst_terms as string | null) || (usd ? "" : `${q.gst_pct ?? 18}% Extra`);
  // text blocks typed in anywhere on the quotation form, and the options (Option A / Option B: two prices for the same roller, never added together)
  let fb: { at: string; text: string }[] = [];
  try { const j = JSON.parse(String(q.free_blocks ?? "[]")); if (Array.isArray(j)) fb = j.filter((b) => b && typeof b.text === "string" && b.text.trim()).map((b) => ({ at: String(b.at), text: String(b.text) })); } catch { /* none */ }
  const hasOpt = lines.some((l) => l.option_label);
  const optLabels = [...new Set(lines.map((l) => l.option_label).filter(Boolean))].sort() as string[];
  const ordered = hasOpt ? [...lines.filter((l) => !l.option_label), ...optLabels.flatMap((lab) => lines.filter((l) => l.option_label === lab))] : lines;

  const render = async (sc: number): Promise<{ buffer: Buffer; pages: number }> => {
  const doc = new PDFDocument({ size: "A4", margin: 0 });
  let pages = 1;
  doc.on("pageAdded", () => { pages++; });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const L = 40, R = 555, W = R - L;

  // letterhead: the round emblem (cropped from the logo) beside the name, as on the sent quotations
  const logo = path.resolve(process.cwd(), "public", "logo.jpg");
  if (fs.existsSync(logo)) { doc.save(); doc.rect(L, 40, 88, 66).clip(); doc.image(logo, L, 40, { height: 66 }); doc.restore(); }
  doc.font("Times-Roman").fontSize(8).fillColor("#000").text(`GST No. ${q.unit_gst ?? ""}`, 330, 28, { width: R - 330, align: "right" });
  doc.font("Times-Bold").fontSize(21).fillColor(RED).text("Ashoka Rolls LLP", 140, 46, { width: 410 });
  doc.font("Times-Roman").fontSize(9.5).fillColor("#222");
  doc.text(String(q.unit_address ?? "Plot No. 11, Site-2, Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)"), 140, 74, { width: 410 });
  doc.text(`E-Mail- ${q.unit_email ?? "marketing@ashokarolls.com"}, Website – www. ashokarolls.com`, 140, doc.y + 1, { width: 415 });
  doc.font("Times-Bold").fontSize(11).fillColor("#000").text("Quotation", L, 128, { width: W, align: "center" });

  const cx = [L, L + 70, 395, 460, R];
  const hline = (yy: number) => doc.moveTo(L, yy).lineTo(R, yy).stroke();
  const vline = (x: number, y1: number, y2: number) => doc.moveTo(x, y1).lineTo(x, y2).stroke();
  doc.lineWidth(0.8).strokeColor("#222");

  // boxed To / No. / Date / Attn / intro
  const top = 148;
  let y = top;
  doc.font("Times-Bold").fontSize(14).text(`M/s. ${String(q.client_name).toUpperCase()}`, L + 6, y + 10, { width: 255 });
  const afterName = doc.y;
  doc.font("Helvetica-Bold").fontSize(8).text(q.bill_to_place ? String(q.bill_to_place) : q.city ? `${q.city}${q.state ? " – (" + q.state + ")" : ""}` : "", L + 6, afterName + 2, { width: 290 });
  const row1 = Math.max(52, doc.y + 8 - y);
  doc.font("Helvetica").fontSize(10).fillColor(GREEN).text("Quotation No.", 330, y + 8, { width: 100 }).text("Dated", 330, y + 24, { width: 100 });
  // the number stays on ONE line (a long number with "(Rev 1)" is set a little smaller), so it never runs into the date under it
  const qnoText = String(q.quote_no) + (Number(q.revision) > 0 ? ` (Rev ${q.revision})` : "");
  let qnoSize = 9.5; while (qnoSize > 6 && doc.fontSize(qnoSize).widthOfString(qnoText) > R - 419) qnoSize -= 0.25;
  doc.fillColor("#000").fontSize(qnoSize).text(qnoText, 415, y + 8, { lineBreak: false }).fontSize(10).text(fmt(String(q.quote_date)), 415, y + 24, { width: 110 });
  y += row1; hline(y);
  if (q.attn) { doc.font("Helvetica-Bold").fontSize(10).text(`Kind Attn.: ${q.attn}`, L + 6, y + 6, { width: W - 12 }); y += 24; hline(y); }
  doc.font("Helvetica").fontSize(10).text(String(q.salutation ?? "Dear Sir,"), L + 6, y + 8, { width: W - 12 });
  doc.text(String(q.intro_text || "With reference to the discussion, we had with your good self, we are pleased to quote our best rates for following Rolls as below:-"), L + 6, doc.y + 2, { width: W - 12 });
  for (const b of fb.filter((x) => x.at === "greeting")) doc.font("Helvetica").fontSize(10).fillColor("#000").text(b.text, L + 6, doc.y + 6, { width: W - 12 });
  y = doc.y + 10; hline(y);

  // table, continued on the next page when there are many rolls
  let segTop = top;
  const tableHead = () => {
    doc.font("Helvetica-Bold").fontSize(10).fillColor(GREEN);
    doc.text("S. No.", cx[0] + 6, y + 8, { width: 60 }).text("Particulars", cx[1] + 6, y + 8, { width: 250 }).text("Qty in Nos.", cx[2] + 4, y + 8, { width: 60 }).text(usd ? "Price in USD" : "Price in Rs.", cx[3] + 6, y + 8, { width: 90 });
    const hs = y; y += 28; hline(y); return hs;
  };
  let headTop = tableHead();
  const closeSegment = (yEnd: number) => { hline(segTop); hline(yEnd); vline(L, segTop, yEnd); vline(R, segTop, yEnd); for (const x of cx.slice(1, 4)) vline(x, headTop, yEnd); };
  doc.fillColor("#000").fontSize(10.5 * sc);
  // a row with no quantity and no price is a line of text (a heading such as "Option B" or "OR"): printed in the particulars column, not numbered
  const isTextRow = (l: { qty: number; unit_price: number }) => l.qty === 0 && l.unit_price === 0;
  const nums = new Map<object, number>(); { let c = 0; for (const l of ordered) { if (!isTextRow(l)) c++; nums.set(l, c); } }
  for (const [li, l] of ordered.entries()) {
    if (hasOpt && l.option_label && l.option_label !== (ordered[li - 1]?.option_label ?? "")) {
      const hh = 26 * sc;
      if (y + hh + 40 > 730) { closeSegment(y); doc.addPage(); y = 40; segTop = 40; headTop = tableHead(); doc.fillColor("#000").fontSize(10.5 * sc); }
      hline(y); doc.font("Helvetica-Bold").fontSize(11 * sc).fillColor(GREEN).text(`Option ${l.option_label}`, cx[1] + 6, y + 7, { width: cx[2] - cx[1] - 14 }); doc.fillColor("#000").fontSize(10.5 * sc);
      y += hh; hline(y);
    }
    const h = Math.max((isTextRow(l) ? 26 : 34) * sc, doc.font("Helvetica-Bold").heightOfString(l.description, { width: cx[2] - cx[1] - 14 }) + 22 * sc);
    if (y + h > 730) { closeSegment(y); doc.addPage(); y = 40; segTop = 40; headTop = tableHead(); doc.fillColor("#000").fontSize(10.5 * sc); }
    doc.font("Helvetica-Bold").fontSize(10.5 * sc);
    if (!isTextRow(l)) doc.text(`${nums.get(l)}.`, cx[0] + 6, y + 10, { width: 60 });
    if (isTextRow(l)) doc.fillColor(GREEN);
    doc.text(l.description, cx[1] + 6, y + 10, { width: cx[2] - cx[1] - 14 });
    if (isTextRow(l)) doc.fillColor("#000");
    if (!isTextRow(l)) {
      doc.text(String(l.qty).padStart(2, "0"), cx[2], y + 10, { width: cx[3] - cx[2], align: "center" });
      doc.text(usd ? `${usdFmt(l.unit_price)} Each` : `${inr(l.unit_price)}/- Each`, cx[3] + 4, y + 10, { width: R - cx[3] - 8, align: "center" });
    }
    y += h;
  }
  if (hasOpt) {
    // options are alternatives: each one gets its own total (the lines with no option count in each); nothing is ever added across options
    for (const lab of optLabels) {
      const mine = ordered.filter((l) => !l.option_label || l.option_label === lab);
      if (!ordered.some((l) => !l.option_label) && mine.length < 2) continue;
      const tq = mine.reduce((a, l) => a + l.qty, 0), tp = mine.reduce((a, l) => a + l.qty * l.unit_price, 0);
      if (y + 34 > 730) { closeSegment(y); doc.addPage(); y = 40; segTop = 40; headTop = tableHead(); }
      hline(y);
      doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#000");
      doc.text(`Total - Option ${lab} (${tq} ${tq === 1 ? "Roller" : "Rollers"})`, cx[1], y + 11, { width: cx[2] - cx[1] - 8, align: "right" });
      doc.text(String(tq).padStart(2, "0"), cx[2], y + 11, { width: cx[3] - cx[2], align: "center" });
      doc.text(money(tp), cx[3] + 4, y + 11, { width: R - cx[3] - 8, align: "center" });
      y += 34;
    }
  }
  if (!hasOpt && q.show_total && lines.length > 1) {
    const tq = lines.reduce((a, l) => a + l.qty, 0), tp = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
    if (y + 34 > 730) { closeSegment(y); doc.addPage(); y = 40; segTop = 40; headTop = tableHead(); }
    hline(y);
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#000");
    doc.text(`Total (${tq} ${tq === 1 ? "Roller" : "Rollers"})`, cx[1], y + 11, { width: cx[2] - cx[1] - 8, align: "right" });
    doc.text(String(tq).padStart(2, "0"), cx[2], y + 11, { width: cx[3] - cx[2], align: "center" });
    doc.text(money(tp), cx[3] + 4, y + 11, { width: R - cx[3] - 8, align: "center" });
    y += 34;
  }
  // terms go on this page when they fit under the rolls, otherwise on a page of their own
  const mfgNeed: string[] = Array.isArray(q.mfg) ? (q.mfg as unknown as string[]).filter(Boolean) : [];
  const txNeed = mfgNeed.length ? L + 262 : L + 6;
  doc.font("Helvetica").fontSize(10 * sc);
  let termsH = 20 * sc;
  for (const [k, v] of [["Validity", q.validity], ["Delivery", q.delivery], ["Rate", q.rate_terms], ["Payment", q.payment_terms], ["GST", gstLine]] as [string, string | number | null][]) if (v) termsH += 4 + Math.max(doc.heightOfString(k, { width: 56 }), doc.heightOfString(`: ${String(v)}`, { width: R - txNeed - 64 }));
  if (q.extra_terms) termsH += 4 + doc.heightOfString(String(q.extra_terms), { width: R - txNeed - 6 });
  let mfgH = 0;
  if (mfgNeed.length) { mfgH = 20 * sc; for (const m of mfgNeed) mfgH += 4 + doc.font("Helvetica-Bold").heightOfString(m, { width: 250 }); }
  const endBlocks = fb.filter((b) => b.at === "end");
  // a long specification at the end may run on to the next page, so only the sign-off is reserved when there is none
  const signNeed = endBlocks.length ? 20 * sc : 100 * sc;
  const freeH = fb.filter((b) => b.at !== "greeting" && b.at !== "end").reduce((a, b) => a + doc.font("Helvetica").fontSize(10 * sc).heightOfString(b.text, { width: W - 12 }) + 8, 0);
  if (y + 6 + freeH + Math.max(termsH, mfgH) + 40 + signNeed > 762) { closeSegment(y); doc.addPage(); y = 40; segTop = 40; headTop = 40; } else y = Math.max(y, headTop + 28 + 170);
  const bodyEnd = y; hline(bodyEnd);
  if (segTop === 40 && headTop === 40) { /* terms page: box starts at the top */ }
  for (const x of cx.slice(1, 4)) if (headTop !== 40) vline(x, headTop, bodyEnd);

  let ty = bodyEnd + 6;
  for (const b of fb.filter((x) => x.at === "table")) { doc.font("Helvetica").fontSize(10 * sc).fillColor("#000").text(b.text, L + 6, ty, { width: W - 12 }); ty = doc.y + 8; }
  // a new roll also prints its Manufacturing & Design Concept on the left, with the terms on the right
  const mfg: string[] = Array.isArray(q.mfg) ? (q.mfg as unknown as string[]).filter(Boolean) : [];
  const tx = mfg.length ? L + 262 : L + 6;
  let leftEnd = ty;
  if (mfg.length) {
    doc.font("Helvetica-Bold").fontSize(10 * sc).fillColor(GREEN).text("Manufacturing & Design Concept:", L + 6, ty, { width: 250, underline: true });
    doc.font("Helvetica-Bold").fontSize(10 * sc).fillColor("#000");
    for (const m of mfg) doc.text(m, L + 6, doc.y + 4, { width: 250 });
    leftEnd = doc.y;
  }
  doc.font("Helvetica-Bold").fontSize(10 * sc).fillColor(GREEN).text("Term & Conditions:", tx, ty, { width: R - tx - 6, underline: mfg.length > 0 });
  doc.font("Helvetica").fontSize(10 * sc).fillColor("#000");
  const terms: [string, string | number | null][] = [
    ["Validity", q.validity], ["Delivery", q.delivery], ["Rate", q.rate_terms], ["Payment", q.payment_terms], ["GST", gstLine],
  ];
  for (const [k, v] of terms) if (v) { const yy = doc.y + 4; doc.text(k, tx, yy, { width: 56 }); doc.text(`: ${String(v)}`, tx + 58, yy, { width: R - tx - 64 }); }
  if (q.extra_terms) doc.text(String(q.extra_terms), tx, doc.y + 4, { width: R - tx - 6 });
  ty = Math.max(doc.y, leftEnd) + 8; hline(ty);
  for (const b of fb.filter((x) => x.at === "terms")) { doc.font("Helvetica").fontSize(10 * sc).fillColor("#000").text(b.text, L + 6, ty + 5, { width: W - 12 }); ty = doc.y + 6; hline(ty); }
  doc.fillColor(GREEN).text(String(q.closing_text || "We appreciate the opportunity to quote and look forward to your valuable order."), L + 6, ty + 5, { width: W - 12 });
  // the specification at the end continues straight on from the terms; when it reaches the bottom of the page the box is closed and carried on at the top of the next page
  let boxTopY = headTop === 40 ? 40 : segTop, topLineY = headTop === 40 ? 40 : top;
  let ey = doc.y + 6;
  const closeBox = (yy: number) => { hline(yy); vline(L, boxTopY, yy); vline(R, boxTopY, yy); hline(topLineY); };
  for (const b of endBlocks) {
    doc.font("Helvetica").fontSize(10 * sc).fillColor("#000");
    const lh = doc.currentLineHeight(true);
    // a block that uses **bold** marks prints as a specification: bold headings, "- " points indented, "Label<tab>: value" lines in two columns, a little air between parts
    const rich = b.text.includes("**"); let prevKv = false;
    for (const para of b.text.split("\n")) {
      const clean = para.replace(/\*\*/g, "");
      const isBul = rich && /^\s*- /.test(clean);
      const ind = isBul ? 14 : 0;
      const isHead = rich && !clean.includes("\t") && /^\*\*/.test(para.trim());
      const kv = rich && clean.includes("\t");
      const anyBold = rich && para.includes("**");
      doc.font(anyBold ? "Helvetica-Bold" : "Helvetica").fontSize(10 * sc);
      const ph = para === "" || kv ? lh : doc.heightOfString(clean.trim(), { width: W - 12 - ind });
      const pre = (isHead || (prevKv && !kv)) && ey > 60 ? 4 : 0; prevKv = kv;
      if (ey + pre + ph > 748) { closeBox(ey + 5); doc.addPage(); boxTopY = 40; topLineY = 40; ey = 46; doc.font("Helvetica").fontSize(10 * sc).fillColor("#000"); } else ey += pre;
      if (para === "") { ey += lh; continue; }
      if (!rich) { doc.text(para, L + 6, ey, { width: W - 12 }); ey = doc.y; continue; }
      if (kv) {
        const [lab, val] = clean.split("\t");
        doc.font(anyBold ? "Helvetica-Bold" : "Helvetica").text(lab, L + 6, ey, { width: 150, lineBreak: false });
        doc.text(val, L + 6 + 150, ey, { width: W - 12 - 150 }); ey = doc.y + 0.5; continue;
      }
      const segs = para.split("**").map((t, i) => ({ t, bold: i % 2 === 1 })).filter((x) => x.t !== "");
      segs.forEach((sg, i) => { doc.font(sg.bold ? "Helvetica-Bold" : "Helvetica"); doc.text(i === 0 ? sg.t.replace(/^\s+/, "") : sg.t, i === 0 ? L + 6 + ind : undefined, i === 0 ? ey : undefined, i === 0 ? { width: W - 12 - ind, continued: i < segs.length - 1 } : { continued: i < segs.length - 1 }); });
      ey = doc.y + (isBul ? 1 : 2.5);
    }
    ey += 6;
  }
  let boxEnd = (endBlocks.length ? ey - 6 : doc.y) + 5;
  if (endBlocks.length) { closeBox(boxEnd); } else { hline(boxEnd); vline(L, boxTopY, boxEnd); vline(R, boxTopY, boxEnd); hline(topLineY); }
  // the sign-off needs room under the box; if the page is full it starts a fresh one
  if (boxEnd + 14 + 100 * sc > 762) { doc.addPage(); boxEnd = 26; }

  // sign-off
  let sy = boxEnd + 14;
  doc.fillColor("#000").font("Helvetica").fontSize(10 * sc).text("Thanks & Regards", L + 4, sy);
  sy = doc.y + 18 * sc;
  doc.text("For, ", L + 6, sy, { continued: true }).font("Helvetica-Bold").text("Ashoka Rolls LLP.");
  if (q.mgr_name) {
    doc.font("Helvetica-Bold").text(String(q.mgr_name).replace(/^P R /, "P.R. ") + (q.mgr_title ? `-${q.mgr_title}` : ""), 330, sy, { width: R - 330 });
    if (q.mgr_phone) doc.font("Helvetica").text(`M.No. : ${q.mgr_phone}`, 330, doc.y, { width: R - 330 });
  }
  // more sales people under the first: each with the mobile number
  try {
    const more = JSON.parse(String(q.more_sales ?? "[]"));
    if (Array.isArray(more)) for (const m of more) {
      if (!m || !String(m.name ?? "").trim()) continue;
      doc.font("Helvetica-Bold").text(String(m.name).trim().replace(/^P R /, "P.R. "), 330, doc.y + 4, { width: R - 330 });
      if (String(m.phone ?? "").trim()) doc.font("Helvetica").text(`M.No. : ${String(m.phone).trim()}`, 330, doc.y, { width: R - 330 });
    }
  } catch { /* none */ }
  doc.font("Helvetica-Bold").text("Mohit Gupta.", L + 6, sy + 44 * sc).font("Helvetica").text("Managing Director", L + 6, doc.y);

  // footer
  doc.font("Helvetica-Bold").fontSize(7.5).fillColor(RED).text("Ghaziabad /Ahmedabad", L, 770, { width: W, align: "center" });
  doc.font("Helvetica").fontSize(9.5).fillColor(GREEN).text("MANUFACTURERS OF ALL KINDS OF INDUSTRIAL AND PRINTING ROLLERS.", L, 781, { width: W, align: "center" });
  doc.fontSize(7).fillColor("#000").text("Works (Unit-1) :- Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)", L, 794, { width: W, align: "center" });
  doc.text("Head Office & Works (Unit-2) :- Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)", L, 803, { width: W, align: "center" });

  doc.end();
  return { buffer: await done, pages };
  };
  // normal size first; if the rolls and terms run past one page, the type is made a little smaller, in steps, until it fits; many rolls simply run on to a second page
  let out = await render(1);
  for (const sc of [0.94, 0.88, 0.82, 0.77]) { if (out.pages === 1) break; const t = await render(sc); if (t.pages === 1) { out = t; break; } }
  const buffer = out.buffer;
  const safe = String(q.quote_no).replace(/[^A-Za-z0-9]+/g, "_");
  // the file is named exactly like the mail subject: company - Quotation for work - number - date
  const { quoteMail } = await import("./quoteMail");
  const mail = await quoteMail(id).catch(() => null);
  const named = mail?.subject.replace(/[\/:*?"<>|]+/g, "-").replace(/\s+-\s+-\s+/g, " - ").replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim().slice(0, 180); // a dash or accent typed in a line must not break the file name
  return { filename: named ? `${named}.pdf` : `${safe}${Number(q.revision) > 0 ? "_Rev" + q.revision : ""}.pdf`, buffer };
}
