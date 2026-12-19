// A client's challan: the paper the rollers came in on. Upload it, the app reads it and finds the enquiry, PI and quotation it belongs to.
// The person confirms; on Save the job card is made, the copy is filed, and the people named on the challan are added to the company's contacts,
// linked to the enquiry, so the PI mail can go to them. Reading saves nothing but the uploaded file.
import fs from "node:fs";
import path from "node:path";
import { one, query, run } from "./db";
import { clearCache } from "./cache";
import { ATT_DIR, docHref } from "./files";
import { extractText } from "./ingest/extract";
import { isoOf, numOf, readDocJson, str } from "./docRead";
import { fuzzyCompanies } from "./fuzzy";
import { matchPi, type PiMatch } from "./piMatch";
import { addPeople, badEmail, readPeople } from "./docPeople";
import { makePiFirstEnquiry, type PiGuess, type PiLine } from "./uploadedPi";
import type { ChallanDup, ChallanGuess, ChallanLine, ChallanMatch, ChallanMatchResult, ChallanPerson, ChallanSave, ChallanSaved } from "./challanTypes";

const OURS_GST = /^(09|24)ABNFA7944B/;

/** "for grinding & recoating" -> "Re-coating + Grinding" (the words the rest of the app uses). */
function workWords(t: string): string {
  const out = [/re-?coat|re-?rubber|re-?cover|rubber(?:ing| lining)/i.test(t) ? "Re-coating" : "", /grind/i.test(t) ? "Grinding" : "", /repair|journal|bearing|shaft change/i.test(t) ? "Repair" : ""].filter(Boolean);
  return out.length ? out.join(" + ") : /\bnew\b/i.test(t) ? "New roll" : t.trim().slice(0, 60);
}

const PROMPT = `This is a challan (delivery challan, returnable gate pass / RGP, job work challan or material outward note) with which a CLIENT sent rollers to Ashoka Rolls LLP for work. Ashoka Rolls is the receiver (the job worker); the company that issued the challan and owns the rollers is the client. It may be printed, a photo, a scan or handwritten. Read it carefully, whatever its layout, and return ONLY one JSON object with these keys:
"company" (the CLIENT's full name; never Ashoka), "address" (the client's address, one line), "city", "state" (full Indian state name), "gstNo" (the CLIENT's GSTIN; never Ashoka's, which starts 09ABNFA or 24ABNFA),
"challanNo", "date" (challan date as YYYY-MM-DD; dates are written day first, a two-digit year such as 26 means 2026), "poRef" (the client's PO / work order / job order number if printed), "sentTo" (the Ashoka Rolls address the material was sent to),
"vehicleNo", "transporter", "ewayNo" (e-way bill number), "returnBy" (expected return date, YYYY-MM-DD), "value" (declared value of the material, a number),
"remarks" (purpose and special instructions, in one or two sentences),
"other": array of {"label","value"} for every other filled-in field printed or written on the challan that has no key here (for example drawing number, HSN code, weight, gate pass number, department, budget number),
"lines": array, one entry per roller or item, each with "description" (the FULL text of the item as printed), "roller" (the roller's name), "work" (the work asked, in the words printed), "qty", "dia" (present diameter, mm), "finishDia" (required finished diameter, mm), "fl" (face length, mm), "camber", "hardness", "rubber" (rubber or coating type), "jobNo" (the roller's own number or serial, if printed), "thickness" (coating or shell thickness), "journalRepair" (journal / thread / bearing seat work asked), "remark",
"people": every person and every email address belonging to the CLIENT that is printed or written anywhere on the document (letterhead, footer, contact person, prepared by, handwritten notes): each with "name" ("" if only an email address is given), "designation", "email", "phone". Never include anyone from Ashoka Rolls.
Numbers are plain numbers. Use null or "" for anything that is not there. Never guess, and copy email addresses letter by letter.`;

/** Keeps the uploaded file and reads what it says. */
export async function readChallan(name: string, buf: Buffer): Promise<ChallanGuess> {
  const dir = path.join(ATT_DIR, "challan", new Date().toISOString().slice(0, 7));
  fs.mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^A-Za-z0-9._ \-()&]+/g, "_").slice(-120);
  const file = path.join(dir, `${Date.now().toString(36)}_${safe}`);
  fs.writeFileSync(file, buf);
  const text = (await extractText(name, /\.pdf$/i.test(name) ? "application/pdf" : "", buf).catch(() => "")).replace(/\r/g, "");
  const ai = await readDocJson<Record<string, unknown>>(name, buf, text, PROMPT);
  const d = ai.data ?? {};
  const lines: ChallanLine[] = (Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : []).map((l) => {
    const description = str(l.description, 600);
    return { roller: str(l.roller, 90) || description.slice(0, 90), work: workWords(str(l.work, 120) || (/grind|coat|rubber|repair/i.test(description) ? description : "")), qty: Math.max(1, Math.round(numOf(l.qty) ?? 1)),
      dia: numOf(l.dia), finishDia: numOf(l.finishDia), fl: numOf(l.fl), camber: str(l.camber, 40), hardness: str(l.hardness, 40), rubber: str(l.rubber, 80), jobNo: str(l.jobNo, 40), remark: str(l.remark, 200), thickness: str(l.thickness, 40), journalRepair: str(l.journalRepair, 80) };
  }).filter((l) => l.roller);
  let gstNo = str(d.gstNo, 20).toUpperCase().replace(/\s+/g, ""); if (OURS_GST.test(gstNo)) gstNo = "";
  const company = str(d.company, 160);

  const people = await readPeople(d.people, text, company);

  const no = str(d.challanNo, 60), date = isoOf(d.date);
  const dup = await findDup(company, no);
  const warnings = [
    ...(ai.data ? [] : [`The AI could not read this file (${ai.why}). Type the details below.`]),
    ...(ai.data && !company ? ["The company name was not found."] : []), ...(ai.data && !no ? ["The challan number was not found."] : []), ...(ai.data && !date ? ["The challan date was not found."] : []),
    ...(ai.data && !lines.length ? ["No rollers were read: add them below."] : []),
    ...(ai.data && !people.some((p) => p.email) ? ["No email address of the client was found on this challan."] : []),
  ];
  return {
    path: file, name, company, address: str(d.address, 400), city: str(d.city, 60), state: str(d.state, 60), gstNo, challanNo: no, date, receivedOn: "",
    unit: /ahmedabad|kheda|gujarat/i.test(str(d.sentTo, 400)) ? "Ahmedabad" : "Ghaziabad", poRef: str(d.poRef, 60), remarks: str(d.remarks, 400), lines, people, warnings, readByAi: !!ai.data, dup,
    jobCardNo: "", vehicleNo: str(d.vehicleNo, 60), transporter: str(d.transporter, 120), ewayNo: str(d.ewayNo, 40), returnBy: isoOf(d.returnBy), value: numOf(d.value),
    extra: (Array.isArray(d.other) ? (d.other as Record<string, unknown>[]) : []).map((x) => ({ label: str(x.label, 60), value: str(x.value, 300) })).filter((x) => x.label && x.value && !/job\s*worker|copy\s*type/i.test(x.label) && !/ashoka|(09|24)ABNFA7944B/i.test(x.value)).slice(0, 20),
  };
}

/** The same company's challan of this number, if it is already in the app. */
export async function findDup(company: string, challanNo: string): Promise<ChallanDup | null> {
  const no = challanNo.trim(); if (!no || company.trim().length < 3) return null;
  const top = (await fuzzyCompanies(company, 1))[0]; if (!top || top.score < 0.8) return null;
  return (await one<ChallanDup>('SELECT jc.id AS "jobcardId", jc.job_no AS "jobNo", c.name AS company FROM jobcards jc JOIN clients c ON c.id=jc.client_id WHERE jc.client_id=$1 AND lower(trim(jc.challan_in_no))=lower($2) ORDER BY jc.id LIMIT 1', [top.id, no])) ?? null;
}

/** Which enquiry, PI, PO and quotation the challan belongs to: a PO that names the challan, then roller, type of work and size compared. */
export async function matchChallan(g: Pick<ChallanGuess, "company" | "challanNo" | "poRef" | "lines">, include?: number | null): Promise<ChallanMatchResult> {
  const asPi = {
    company: g.company, piNo: "",
    lines: g.lines.map((l): PiLine => ({
      description: [l.roller, l.work, l.rubber].filter(Boolean).join(" "), qty: l.qty, rate: 0, amount: 0, roller: l.roller, coating: l.rubber, dia: l.finishDia ?? l.dia, fl: l.fl,
      work: l.work === "Grinding" ? "grinding" : l.work === "Re-coating" ? "recoating" : l.work === "Repair" ? "repair" : "",
    })),
  } as unknown as PiGuess;
  // a PO of this company that carries this challan number (RGP / DC no.), or whose number is the one printed on the challan
  const co = g.company ? (await fuzzyCompanies(g.company, 1))[0] : undefined;
  const esc = (t: string) => t.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whole = (t: string) => (t.trim().length >= 2 ? `(^|[^0-9A-Za-z])${esc(t)}($|[^0-9A-Za-z])` : null);
  const named = co && co.score >= 0.7 && (whole(g.challanNo) || whole(g.poRef))
    ? await query<{ enquiry_id: number; po_no: string | null; by: string }>(
      `SELECT o.enquiry_id, o.po_no, CASE WHEN $2::text IS NOT NULL AND (COALESCE(o.rgp_dc_no,'') ~* $2 OR COALESCE(o.challan_in_no,'') ~* $2) THEN 'challan' ELSE 'po' END AS by
       FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id
       WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND (($2::text IS NOT NULL AND (COALESCE(o.rgp_dc_no,'') ~* $2 OR COALESCE(o.challan_in_no,'') ~* $2)) OR ($3::text IS NOT NULL AND COALESCE(o.po_no,'') ~* $3))`,
      [co.id, whole(g.challanNo), whole(g.poRef)])
    : [];
  const m = await matchPi(asPi, { include: [...new Set([...named.map((n) => n.enquiry_id), ...(include ? [include] : [])])], docs: true });
  const ids = m.matches.map((x) => x.enquiryId);
  const pos = ids.length ? await query<{ enquiry_id: number; id: number; po_no: string | null; value: number | null; pdf_url: string | null }>("SELECT enquiry_id, id, po_no, value::float8 AS value, pdf_url FROM purchase_orders WHERE enquiry_id = ANY($1::int[]) ORDER BY po_date DESC NULLS LAST, id DESC", [ids]) : [];
  const pis = ids.length ? await query<{ enquiry_id: number; id: number; pi_no: string | null; revision: number; amount: number | null }>("SELECT enquiry_id, id, pi_no, revision, amount::float8 AS amount FROM proforma_invoices WHERE enquiry_id = ANY($1::int[]) ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC", [ids]) : [];
  const jcs = ids.length ? await query<{ enquiry_id: number; challan_in_no: string | null }>("SELECT enquiry_id, challan_in_no FROM jobcards WHERE enquiry_id = ANY($1::int[])", [ids]) : [];
  const matches: ChallanMatch[] = m.matches.map((x: PiMatch) => {
    const mine = pis.filter((p) => p.enquiry_id === x.enquiryId);
    const challans = jcs.filter((j) => j.enquiry_id === x.enquiryId).map((j) => j.challan_in_no ?? "(no number)");
    const rollerAndWork = x.compare.some((c) => c.same.roller && c.same.work !== false);
    const sizeAndRoller = x.compare.some((c) => c.same.size && (c.same.roller || c.same.work));
    const byPo = named.find((n) => n.enquiry_id === x.enquiryId);
    const good = !x.otherCompany && (!!byPo || (!challans.length && (sizeAndRoller || (rollerAndWork && mine.length > 0))));
    // one line per PO number (the same PO is sometimes recorded twice)
    const orders = pos.filter((p) => p.enquiry_id === x.enquiryId).filter((p, i, a) => a.findIndex((q) => (q.po_no ?? `#${q.id}`) === (p.po_no ?? `#${p.id}`)) === i);
    const why = [...new Set(x.compare.flatMap((c) => [c.same.roller ? "roller" : "", c.same.work ? "type of work" : "", c.same.size ? "size" : ""]).filter(Boolean))];
    return {
      enquiryId: x.enquiryId, company: x.company, date: x.date, label: x.label, otherCompany: !!x.otherCompany, quotes: x.quotes.map((q) => q.label), compare: x.compare,
      pis: mine.map((p) => ({ id: p.id, label: `${p.pi_no ?? "PI"}${p.revision > 0 ? ` Rev ${p.revision}` : ""}${p.amount ? ` · ₹${Math.round(p.amount).toLocaleString("en-IN")}` : ""}` })),
      pos: orders.map((p) => ({ id: p.id, label: `${p.po_no ?? "PO (no number)"}${p.value ? ` · ₹${Math.round(p.value).toLocaleString("en-IN")}` : ""}`, href: docHref(p.pdf_url) })),
      challans, good, why: [byPo ? (byPo.by === "challan" ? `PO ${byPo.po_no ?? ""} names this challan` : `PO number ${byPo.po_no ?? ""} is on the challan`) : "", why.length ? `same ${why.join(", ")}` : ""].filter(Boolean).join("; "),
    };
  });
  const rank = (x: ChallanMatch) => (x.good ? 4 : 0) + (x.good && named.some((n) => n.enquiry_id === x.enquiryId) ? 4 : 0) + (x.good && (x.pis.length || x.pos.length) ? 1 : 0);
  matches.sort((a, b) => rank(b) - rank(a));
  const best = matches[0];
  const suggest = best?.good
    ? { enquiryId: best.enquiryId, text: `Option A: ${best.why}${best.pis.length ? `. It has PI ${best.pis[0].label}` : ""}${best.pos.length ? `. It has PO ${best.pos[0].label}` : ""}.` }
    : { enquiryId: null, text: matches.length ? `Make a new enquiry: no open match found for these rollers. The closest ones are shown for comparison${best.challans.length ? " (Option A already has a challan)" : ""}.` : "Make a new enquiry: nothing in the app matches this challan." };
  return { lines: m.lines, matches, suggest };
}

/** Records the challan: job card + rollers + file + contacts, against the chosen enquiry, or a new one made from the challan. */
export async function recordChallan(a: ChallanSave): Promise<ChallanSaved> {
  let file: string | null = null;
  if (a.path) {
    const full = path.resolve(a.path), root = path.resolve(ATT_DIR).toLowerCase() + path.sep;
    if (!full.toLowerCase().startsWith(root) || !fs.existsSync(full)) throw new Error("The uploaded file is not there any more: upload it again.");
    file = full;
  }
  const no = a.challanNo.trim();
  if (!no) throw new Error("Type the challan number.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) throw new Error("Pick the challan date.");
  const received = /^\d{4}-\d{2}-\d{2}$/.test(a.receivedOn) ? a.receivedOn : null; // empty stays empty
  const lines = a.lines.filter((l) => l.roller.trim());
  if (!lines.length) throw new Error("Add at least one roller.");
  const bad = badEmail(a.people);
  if (bad) throw new Error(`This email address does not look right: ${bad.email}. Correct it or untick it.`);

  let enquiryId = a.enquiryId ?? null, created = false, clientId: number;
  const dupOf = (cid: number) => one<{ id: number; job_no: string | null }>("SELECT id, job_no FROM jobcards WHERE client_id=$1 AND lower(trim(challan_in_no))=lower($2) ORDER BY id LIMIT 1", [cid, no]);
  const dupStop = async (cid: number) => {
    const d = await dupOf(cid); if (!d || a.allowDuplicate) return;
    const c = await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [cid]);
    throw Object.assign(new Error(`Challan ${no} of this company is already in the app. Attach this copy to that entry, or tick "a different challan" to save it as new.`), { dup: { jobcardId: d.id, jobNo: d.job_no, company: c?.name ?? "" } satisfies ChallanDup });
  };
  const kinds = [...new Set(lines.flatMap((l) => l.work.split(" + ")).filter((w) => ["Re-coating", "Grinding", "Repair"].includes(w)))].join(" + ");
  if (enquiryId) {
    const e = await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL AND binned_at IS NULL", [enquiryId]);
    if (!e) throw new Error("That enquiry does not exist (or is in the Bin).");
    clientId = e.client_id; await dupStop(clientId);
  } else {
    if (a.company.trim().length < 3) throw new Error("Type the company name.");
    const known = (await fuzzyCompanies(a.company, 1))[0];
    if (known && known.score >= 0.95) await dupStop(known.id);
    const made = await makePiFirstEnquiry({
      company: a.company, city: a.city, address: a.address, work: "job_work", kinds, managerId: a.managerId, source: a.source, date: a.date, userId: a.userId,
      subject: `${kinds || "Job work"}: ${[...new Set(lines.map((l) => l.roller))].join(", ")}`, stage: "po", activity: "Enquiry made from a challan",
      note: "The rollers came on a challan. There was no enquiry or quotation on file.",
    });
    enquiryId = made.enquiryId; clientId = made.clientId; created = true;
    let k = 0;
    for (const l of lines) { k++; await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, coating, qty, dia, fl, other_spec) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [enquiryId, k, l.roller, l.rubber || null, l.qty, l.finishDia ?? l.dia, l.fl, l.work || null]); }
  }
  const co = (await one<{ name: string; party_code: string | null }>("SELECT name, party_code FROM clients WHERE id=$1", [clientId]))!;
  // what the company does not have yet is filled from the challan, only when the challan is of this company (nothing already there is changed)
  await fillCompany(clientId, a, created);

  const jobNo = a.jobCardNo.trim() || null; // never made up by the app
  const jc = (await one<{ id: number }>(
    `INSERT INTO jobcards (job_no, client_id, party_name, party_code, unit, challan_in_no, challan_in_date, received_on, po_ref, remarks, source, enquiry_id, file_url, vehicle_no, transporter, eway_no, return_by, declared_value, extra_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8::date,$9,$10,'app',$11,$12,$13,$14,$15,$16::date,$17,$18) RETURNING id`,
    [jobNo, clientId, co.name, co.party_code, a.unit === "Ahmedabad" ? "Ahmedabad" : "Ghaziabad", no, a.date, received, a.poRef.trim() || null, a.remarks.trim() || null, enquiryId, file ? "file:///" + file.split(path.sep).join("/") : null, ...more(a)]))!;
  let n = 0;
  for (const l of lines) {
    n++;
    await run(`INSERT INTO jobcard_rollers (jobcard_id, line_no, roller_job_no, roll_name, job_work, initial_dia, finish_dia, face_len, qty_in, camber, hardness, rubber_type, in_date, remark, thickness, journal_repair)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::date,$14,$15,$16)`,
      [jc.id, n, l.jobNo || null, l.roller.trim(), l.work || null, l.dia, l.finishDia, l.fl, Math.max(1, Math.round(l.qty || 1)), l.camber || null, l.hardness || null, l.rubber || null, received, l.remark || null, l.thickness || null, l.journalRepair || null]);
  }
  if (file) await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'challan',$3,$4)", [enquiryId, clientId, `Challan ${no} - ${a.name}`, "file:///" + file.split(path.sep).join("/")]);

  const contacts = await addPeople(clientId, enquiryId!, a.people);
  const poNo = await connect(jc.id, enquiryId!, no, a.date, a.poRef, contacts);
  await run("UPDATE enquiries SET sales_manager_id=COALESCE(sales_manager_id,$2) WHERE id=$1", [enquiryId, a.managerId]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Challan recorded: rollers received',$3)", [enquiryId, a.userId, `Challan ${no}${jobNo ? ` · job card ${jobNo}` : ""}${contacts.length ? ` · ${contacts.length} contact(s) from the challan` : ""}`]);
  clearCache();
  const pi = await one<{ id: number }>("SELECT id FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1", [enquiryId]);
  return { enquiryId: enquiryId!, clientId, jobcardId: jc.id, jobNo, created, piId: pi?.id ?? null, contacts, poNo };
}

/** Ties the saved challan to the rest of the enquiry. The PO it belongs to (it names the challan, or its number is on the challan, or it is the only PO)
 *  gets the challan number and date where empty. An enquiry with no contact person gets the one from the challan, so every draft mail picks them up. */
async function connect(jobcardId: number, enquiryId: number, no: string, date: string, poRef: string, contacts: ChallanSaved["contacts"]): Promise<string | null> {
  const main = contacts.find((c) => c.email && c.name) ?? contacts.find((c) => c.email);
  if (main) await run("UPDATE enquiries SET contact_id=$2 WHERE id=$1 AND contact_id IS NULL", [enquiryId, main.id]);
  const pos = await query<{ id: number; po_no: string | null; rgp_dc_no: string | null; challan_in_no: string | null }>("SELECT id, po_no, rgp_dc_no, challan_in_no FROM purchase_orders WHERE enquiry_id=$1 ORDER BY po_date DESC NULLS LAST, id DESC", [enquiryId]);
  const words = (t: string | null) => (t ?? "").toLowerCase().split(/[^a-z0-9\/\-]+/).filter(Boolean);
  const n = no.trim().toLowerCase(), ref = poRef.trim().toLowerCase();
  const po = pos.find((p) => n && (words(p.rgp_dc_no).includes(n) || words(p.challan_in_no).includes(n)))
    ?? pos.find((p) => ref && (p.po_no ?? "").toLowerCase().includes(ref))
    ?? (new Set(pos.map((p) => p.po_no ?? `#${p.id}`)).size === 1 ? pos[0] : undefined);
  if (!po) return null;
  await run("UPDATE jobcards SET po_id=COALESCE(po_id,$2) WHERE id=$1", [jobcardId, po.id]);
  await run("UPDATE purchase_orders SET challan_in_no=COALESCE(NULLIF(challan_in_no,''),$2), challan_in_date=COALESCE(challan_in_date,$3::date) WHERE id=$1", [po.id, no.trim() || null, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null]);
  return po.po_no;
}

/** The extra columns of a job card, in the order the insert uses them. */
function more(a: ChallanSave): [string | null, string | null, string | null, string | null, number | null, string | null] {
  const extra = a.extra.filter((x) => x.label.trim() && x.value.trim()).map((x) => ({ label: x.label.trim(), value: x.value.trim() }));
  return [a.vehicleNo.trim() || null, a.transporter.trim() || null, a.ewayNo.trim() || null, /^\d{4}-\d{2}-\d{2}$/.test(a.returnBy) ? a.returnBy : null, a.value, extra.length ? JSON.stringify(extra) : null];
}

/** What the company does not have yet is filled from the challan, only when the challan is of this company (nothing already there is changed). */
async function fillCompany(clientId: number, a: ChallanSave, isNew: boolean) {
  const same = isNew || (!!a.company.trim() && (await fuzzyCompanies(a.company, 3)).some((x) => x.id === clientId && x.score >= 0.8));
  if (same) await run("UPDATE clients SET gst_no=COALESCE(NULLIF(gst_no,''),NULLIF($2,'')), address=COALESCE(NULLIF(address,''),NULLIF($3,'')), city=COALESCE(NULLIF(city,''),NULLIF($4,'')), state=COALESCE(NULLIF(state,''),NULLIF($5,'')) WHERE id=$1",
    [clientId, a.gstNo.trim().toUpperCase(), a.address.trim(), a.city.trim(), a.state.trim()]);
}

/** The challan is already in the app (typed from the register, say): keep the uploaded copy on that entry. No rollers are added or changed;
 *  empty details are filled, the enquiry is linked if it had none, and the ticked contacts are saved. */
export async function attachChallan(jobcardId: number, a: ChallanSave): Promise<ChallanSaved> {
  if (!a.path) throw new Error("Choose the challan file first.");
  const full = path.resolve(a.path), root = path.resolve(ATT_DIR).toLowerCase() + path.sep;
  if (!full.toLowerCase().startsWith(root) || !fs.existsSync(full)) throw new Error("The uploaded file is not there any more: upload it again.");
  const jc = await one<{ id: number; client_id: number | null; enquiry_id: number | null; challan_in_no: string | null; job_no: string | null }>("SELECT id, client_id, enquiry_id, challan_in_no, job_no FROM jobcards WHERE id=$1", [jobcardId]);
  if (!jc?.client_id) throw new Error("That entry is not linked to a company, so the copy cannot be attached here.");
  let enquiryId = jc.enquiry_id;
  if (!enquiryId && a.enquiryId) enquiryId = (await one<{ id: number }>("SELECT id FROM enquiries WHERE id=$1 AND client_id=$2 AND duplicate_of IS NULL AND binned_at IS NULL", [a.enquiryId, jc.client_id]))?.id ?? null;
  const url = "file:///" + full.split(path.sep).join("/");
  const [vehicle, transporter, eway, returnBy, value, extra] = more(a);
  await run(`UPDATE jobcards SET file_url=$2, enquiry_id=COALESCE(enquiry_id,$3), job_no=COALESCE(NULLIF(job_no,''),$12), po_ref=COALESCE(NULLIF(po_ref,''),$4), remarks=COALESCE(NULLIF(remarks,''),$5), vehicle_no=COALESCE(vehicle_no,$6), transporter=COALESCE(transporter,$7),
             eway_no=COALESCE(eway_no,$8), return_by=COALESCE(return_by,$9::date), declared_value=COALESCE(declared_value,$10), extra_json=COALESCE(extra_json,$11) WHERE id=$1`,
    [jc.id, url, enquiryId, a.poRef.trim() || null, a.remarks.trim() || null, vehicle, transporter, eway, returnBy, value, extra, a.jobCardNo.trim() || null]);
  await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'challan',$3,$4)", [enquiryId, jc.client_id, `Challan ${jc.challan_in_no ?? ""} - ${a.name}`, url]);
  await fillCompany(jc.client_id, a, false);
  const contacts = await addPeople(jc.client_id, enquiryId, a.people);
  const poNo = enquiryId ? await connect(jc.id, enquiryId, jc.challan_in_no ?? a.challanNo, a.date, a.poRef, contacts) : null;
  if (enquiryId) await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Challan copy attached',$3)", [enquiryId, a.userId, `Challan ${jc.challan_in_no ?? ""}${contacts.length ? ` · ${contacts.length} contact(s) from the challan` : ""}`]);
  clearCache();
  const pi = enquiryId ? await one<{ id: number }>("SELECT id FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1", [enquiryId]) : undefined;
  return { attached: true, enquiryId, clientId: jc.client_id, jobcardId: jc.id, jobNo: jc.job_no ?? "", created: false, piId: pi?.id ?? null, contacts, poNo };
}
