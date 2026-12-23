// The quotation mail, written the way the sent ones are: subject = company - Quotation for <work> - number - date,
// a short description of each roll with its price, the number and date, the terms, a closing line, then the signature with the logo.
import { usdFmt } from "./currency";
import { printLines, printWork } from "./quoteLines";
import fs from "node:fs";
import path from "node:path";
import { one, query } from "./db";
import type { InlineImage } from "./gmail";

const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const dmy = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface Parsed { verb: string; roller: string; coating: string; size: string; qty: number; price: number }

function parseLine(l: { description: string; qty: number; unit_price: number; option_label?: string | null }): Parsed {
  // a line typed by hand ("OPTION A - ..." as its first line, or a long sentence) must not become the name of the work in the subject
  const dl = l.description.split("\n").map((x) => x.trim()).filter(Boolean);
  const lab = (l.option_label ?? "").trim();
  const first0 = dl.find((x) => x !== lab && !/^option\s+[a-z0-9]\b/i.test(x)) ?? dl[0] ?? "";
  const first = /^(Re-Coating|Grinding|Repair|New)\s/i.test(first0) ? first0 : first0.length > 45 ? first0.split(/\s[\u2013\u2014-]\s|\(|,|:/)[0].trim().slice(0, 60) : first0;
  const m = first.match(/^(Re-Coating|Grinding|Repair|New)\s+(?:of\s+)?(.+?)(?:\s+With\s+(.+?))?\s*$/i);
  const sz = l.description.match(/Dia\s*([\d.,]+)\s*X\s*([\d.,]+)\s*mm/i);
  return {
    verb: m?.[1] ?? "", roller: (m?.[2] ?? first).trim(), coating: m?.[3] ? `${m[3].replace(/\s*(rubber\s+)?coating$/i, "").trim()} coating` : "",
    size: sz ? `Dia ${sz[1]} x ${sz[2]} mm FL` : "", qty: l.qty, price: l.unit_price,
  };
}

/** "Re-Coating of Size Press Rolls", "Grinding of Couch Roll & Press Roll", "New Press Felt Roll". */
function workOf(ps: Parsed[]): string {
  const verbs = [...new Set(ps.map((p) => p.verb || ""))];
  const part = (verb: string) => {
    const rows = ps.filter((p) => (p.verb || "") === verb);
    const bases = [...new Set(rows.map((p) => p.roller.replace(/^(top|bottom|centre|center|upper|lower)\s+/i, "")))];
    const plural = bases.length === 1 && (rows.length > 1 || rows.reduce((t, p) => t + p.qty, 0) > 1) && !/s$/i.test(bases[0]);
    const names = bases.length === 1 ? bases[0] + (plural ? "s" : "") : bases.slice(0, 3).join(" & ");
    return verb ? (/^new$/i.test(verb) ? `New ${names}` : `${verb} of ${names}`) : names;
  };
  return verbs.map(part).join(" & ");
}

export async function quoteMail(id: number): Promise<{ subject: string; body: string } | null> {
  const q = await one<{ quote_no: string; revision: number; quote_date: string; salutation: string | null; validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; gst_terms: string | null; company: string }>(
    `SELECT q.quote_no, q.revision, q.quote_date::text AS quote_date, q.salutation, q.validity, q.delivery, q.rate_terms, q.payment_terms, q.gst_terms, COALESCE(NULLIF(q.bill_to_name,''), c.name) AS company
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.id=$1`, [id]);
  if (!q) return null;
  const ls = await printLines(id);
  const usd = !!ls[0]?.usd;
  const wk = await printWork(id); // the real lines; a text row (OPTION A, OR) is a heading, not work
  const ps = wk.map(parseLine);
  const options = wk.some((l) => !!l.heading); // OPTION A / OPTION B: alternatives, so no total and each line carries its option name
  const work = workOf(ps) || "your enquiry";
  const date = dmy(q.quote_date);
  const rows = ps.map((p, i) => `${options && wk[i].heading ? wk[i].heading!.replace(/\s*\(budgetary\)\s*$/i, "") : [p.roller, p.coating, p.size].filter(Boolean).join(", ")}${p.qty > 1 ? ` (${p.qty} nos)` : ""}: ${usd ? `${usdFmt(p.price)} each` : `Rs ${inr(p.price)}/- each`}`);
  const nos = ps.reduce((t, p) => t + p.qty, 0);
  const total = ps.reduce((t, p) => t + p.qty * p.price, 0);
  const terms = [["Delivery", q.delivery], ["Payment", q.payment_terms], ["Rate", q.rate_terms], ["GST", q.gst_terms], ["Validity", q.validity]].filter(([, v]) => v && String(v).trim()).map(([k, v]) => `${k}: ${String(v).replace(/(?<=[a-z]{3})\.$/i, "")}`);
  const body = [
    q.salutation ?? "Dear Sir,", "",
    `Please find attached our ${q.revision > 0 ? "revised " : ""}quotation for ${work.toLowerCase()}.`, "",
    ...rows, ...(ps.length > 1 && !options ? [`Total for ${nos} ${nos === 1 ? "roller" : "rollers"}: ${usd ? usdFmt(total) : `Rs ${inr(total)}/-`}`] : []), "",
    `Quotation No.: ${q.quote_no}`, `Dated: ${date}`, "",
    ...(terms.length ? [...terms, ""] : []),
    "Please let us know if you need any clarification. We look forward to your valuable order.", "",
    "Thanks & Regards,",
  ].join("\n");
  // a mail text saved on the quotation itself (e.g. one that has to carry references) replaces the standard one
  const saved = (await one<{ n: string | null }>("SELECT mail_note AS n FROM quotes WHERE id=$1", [id]).catch(() => null))?.n?.trim();
  return { subject: `${q.company} - Quotation for ${work}${q.revision > 0 ? " (Revised)" : ""} - ${q.quote_no} - ${date}`, body: saved || body };
}

/** The signature as it has gone out on every mail: logo, website, both works addresses. */
const SIG_STYLE = "font-family:verdana,sans-serif;font-size:12.8px;background-color:#f2fcee;margin:0;line-height:15px";
export const SIGNATURE_TEXT = [
  "Ashoka Rolls LLP", "www.ashokarolls.com", "",
  "Works (Unit-1) :-", "Block no. 304, Village-Chandana,", "Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)",
  "Head Office cum Works (Unit-2) :-", "Plot No. 11, Site-2, Loni Road Industrial Area", "Mohan Nagar, Ghaziabad-201007 (UP)",
].join("\n");
export const signatureHtml = (): string => [
  `<p style="${SIG_STYLE}"><b>Ashoka Rolls LLP</b></p>`,
  `<p style="${SIG_STYLE}"><img src="cid:ashokalogo" width="200" height="48" alt="Ashoka Rolls" style="display:block;margin:2px 0 6px"><a href="http://www.ashokarolls.com/" style="color:#0b57d0;text-decoration:none"><b>www.ashokarolls.com</b></a></p>`,
  `<p style="${SIG_STYLE}"><b><u>Works (Unit-1)</u> :-</b></p>`,
  `<p style="${SIG_STYLE}">Block no. 304, Village-Chandana,</p>`,
  `<p style="${SIG_STYLE}">Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)</p>`,
  `<p style="${SIG_STYLE}"><b><u>Head Office cum Works (Unit-2)</u> :-</b></p>`,
  `<p style="${SIG_STYLE}">Plot No. 11, Site-2, Loni Road Industrial Area</p>`,
  `<p style="${SIG_STYLE}">Mohan Nagar, Ghaziabad-201007 (UP)</p>`,
].join("");

export function logoInline(): InlineImage[] {
  try { return [{ cid: "ashokalogo", filename: "ashoka-logo.png", mime: "image/png", content: fs.readFileSync(path.join(process.cwd(), "public", "mail-logo.png")) }]; } catch { return []; }
}

/** The message (what you read and edit) as an HTML mail body: paragraphs, then the signature. */
export function mailHtml(body: string): string {
  const paras = body.trim().split(/\n\s*\n/).map((p) => `<p style="font-family:Arial,sans-serif;font-size:14px;margin:0 0 12px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div>${paras}${signatureHtml()}</div>`;
}
