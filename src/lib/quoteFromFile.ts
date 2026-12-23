// A quotation somebody in the company wrote in Word (or PDF): read its words, then make it again in OUR format.
// What is taken from the file: company, attention, date, quotation number, the roller lines with their sizes / quantities / rates, any terms it states.
// Everything else (letterhead, address blocks, the usual wording, signature) comes from our template.
import mammoth from "mammoth";
import { extractText } from "./ingest/extract";
import { one, query, run } from "./db";
import { amendSpec, makeQuote, needsOf, specFromWords, specOfQuote, updateQuote, type Made, type QuoteSpec } from "./quoteAI";
import { financialYear, fmtQuoteNoQ, noBase } from "./quoteNo";

export async function textOfQuoteFile(name: string, buf: Buffer): Promise<string> {
  if (/\.docx$/i.test(name)) return (await mammoth.extractRawText({ buffer: buf })).value;
  if (/\.pdf$/i.test(name)) return extractText(name, "application/pdf", buf);
  throw new Error("Upload a Word (.docx) or PDF file.");
}

/** "ARLLP/TNPL/2026-27/M105Q" -> series TNPL, FY 2026-27, number 105. */
export function numberOnFile(text: string): { series: string; fy: string; n: number } | null {
  const m = text.replace(/\s+/g, " ").match(/ARLLP\s*\/\s*([A-Za-z0-9]+)\s*\/\s*(\d{4}-\d{2})\s*\/\s*M\s*0*(\d+)/i);
  return m ? { series: m[1].toUpperCase(), fy: m[2], n: parseInt(m[3], 10) } : null;
}

const instruction = (text: string) => `Someone in our company wrote the quotation below in a Word/PDF file. Make it again in our standard format.
TAKE FROM THE FILE ONLY: the client's name and town/state, the "Kind Attn" person, the date, the quotation number (the middle code is the series and the digits after M are the number: ARLLP/TNPL/2026-27/M105Q is series "TNPL", number 105), and the work lines EXACTLY as written: each roller / job with its size, quantity and its rate or price.
- A rate written "Rs 2.50 per Sq Cm" is "rate" 2.5 (per sq cm). A fixed amount for an item is "price". If one serial number has several jobs (i), (ii), keep each as its own line with its own rate or price.
- Copy any terms the file states (validity, delivery, rate, payment, GST) in its wording; if it states none leave them null: our template fills the usual wording.
- "description" of each line is its Particulars cell, one fact per line separated by \n: the job title, then "Complete To Size : Ø250 mm x 1300 mm", then Shell Thickness, Hardness etc. EXACTLY as the file lists them. Always also set "dia" and "fl" (mm) from the size.
- The "Mfg & Design Concept" points (Manufactured with..., Fitted with..., Dynamically Balancing...) go in "mfg", one string per point, NOT in any description. Terms the file shows beyond validity/delivery/rate/payment (for example Freight & Packaging Extra at actual) go in "extra".
- "sales" is the person who signs the file (for example P.R.Sinha).
- Replace every existing line with the lines of the file. Ignore the letterhead, address blocks, "we appreciate the opportunity", signatures.
THE FILE:
"""
${text.slice(0, 9000)}
"""`;

/** Checks the made quotation against the file: every rupee amount and every roller size written in the file must be on the quotation. Returns what is NOT. */
export async function checkAgainstFile(text: string, quoteId: number): Promise<string[]> {
  const flat = text.replace(/\s+/g, " ");
  const amounts = new Set<number>();
  for (const m of flat.matchAll(/(?:Rs\.?\s*,?|₹)\s*(\d[\d,\s]*(?:\.\d+)?)/gi)) { const v = parseFloat(m[1].replace(/[,\s]/g, "")); if (Number.isFinite(v) && v >= 100) amounts.add(Math.round(v * 100) / 100); }
  const sizes = new Set<string>();
  for (const m of flat.matchAll(/(\d{2,4})\s*(?:mm)?\s*[xX×]\s*(\d{3,5})/g)) sizes.add(m[1] + "x" + m[2]);
  const lines = await query<{ description: string; qty: number; unit_price: number }>("SELECT description, qty, unit_price::float8 AS unit_price FROM quote_lines WHERE quote_id=$1", [quoteId]);
  const q = await one<{ subtotal: number }>("SELECT subtotal::float8 AS subtotal FROM quotes WHERE id=$1", [quoteId]);
  const have = new Set<number>([q?.subtotal ?? -1]); for (const l of lines) { have.add(Math.round(l.unit_price * 100) / 100); have.add(Math.round(l.unit_price * l.qty * 100) / 100); }
  const blob = lines.map((l) => l.description).join(" ").replace(/[Ø\s]/g, "").toLowerCase();
  const miss: string[] = [];
  for (const a of amounts) if (![...have].some((h) => Math.abs(h - a) < 1)) miss.push(`The file has the amount Rs ${a.toLocaleString("en-IN")} but it is not on the quotation.`);
  for (const z of sizes) { const [d, f] = z.split("x"); if (!blob.includes(`${d}mmx${f}`) && !blob.includes(`${d}x${f}`)) miss.push(`The file has the size ${d} x ${f} mm but it is not on the quotation.`); }
  return miss;
}

export interface FromFile extends Made { quoteNo: string; spec: QuoteSpec; needs: { q: string }[] }

/** quoteId: change that quotation. enquiryId: make (or change the open one of) that enquiry. Neither: a new quotation for the company in the file. */
export async function quoteFromFile(a: { name: string; buf: Buffer; quoteId?: number | null; enquiryId?: number | null; userId: number | null }): Promise<FromFile> {
  const text = await textOfQuoteFile(a.name, a.buf);
  if (text.replace(/\s+/g, "").length < 40) throw new Error("No readable text in that file (a scanned picture?). Upload the Word file itself.");
  const onFile = numberOnFile(text);
  let quoteId = a.quoteId ?? null;
  if (!quoteId && a.enquiryId) quoteId = (await one<{ id: number }>("SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status NOT IN ('sent','superseded') ORDER BY revision DESC, id DESC LIMIT 1", [a.enquiryId]))?.id ?? null;
  let spec: QuoteSpec;
  if (quoteId) { const cur = await specOfQuote(quoteId); if (!cur) throw new Error("Quotation not found."); spec = await amendSpec(cur, instruction(text)); }
  else spec = await specFromWords(instruction(text));
  if (onFile) { spec.series = onFile.series; spec.number = onFile.n; }
  const needs = await needsOf(spec);
  let made: Made;
  if (quoteId) {
    made = await updateQuote(quoteId, spec);
    if (onFile) {
      const cur = await one<{ quote_no: string; revision: number }>("SELECT quote_no, revision FROM quotes WHERE id=$1", [quoteId]);
      const want = fmtQuoteNoQ(`ARLLP/${onFile.series}/${onFile.fy}/M`, onFile.n);
      if (cur && noBase(cur.quote_no) !== noBase(want)) {
        const clash = await one<{ id: number }>("SELECT id FROM quotes WHERE lower(regexp_replace(quote_no,'-q$','','i'))=lower($1) AND id<>$2 AND NOT is_test LIMIT 1", [noBase(want), quoteId]);
        if (clash) made.notes.push(`The file's number ${want} is already used by another quotation, so ${cur.quote_no} was kept.`);
        else { await run("UPDATE quotes SET quote_no=$2 WHERE id=$1", [quoteId, want]); await run("INSERT INTO activity (enquiry_id, action, detail) SELECT enquiry_id,'Quotation number set from the uploaded file',$2 FROM quotes WHERE id=$1", [quoteId, `${cur.quote_no} -> ${want}`]); }
      }
    }
  } else made = await makeQuote(spec, a.userId, a.enquiryId ?? null);
  const q = (await one<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE id=$1", [made.id]))!;
  void financialYear;
  for (const w of await checkAgainstFile(text, made.id)) made.notes.push("CHECK: " + w);
  if (!made.notes.some((n) => n.startsWith("CHECK:"))) made.notes.push("Checked against your file: every amount and size in it is on the quotation.");
  return { ...made, quoteNo: q.quote_no, spec, needs };
}
