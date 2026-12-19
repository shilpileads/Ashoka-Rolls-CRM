// Read-only: for every live enquiry with no roller type, looks in its subject, remarks, mails and invoice/PO PDFs for the roller name and the kind of job.
// Writes proposals to a JSON file (id, roll types found, job kinds found, where it was found). Changes nothing.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { query } from "@/lib/db";

export const ROLLS: [string, RegExp][] = [
  ["BDR Press Roll", /\b(bdr|blind[- ]?drilled)\b[^.\n]{0,25}(press|roll)/i],
  ["Suction Press Roll", /suction[- ]?(press|couch)[- ]?roll|suction press|suction roll|suction couch/i],
  ["Press Roll", /\bpress(?:ure)?[- ]?(?:roll|roller|rolls)\b|\bpressing roll|\bgranite roll|\bnip roll/i],
  ["Felt Roll", /\b(?:wet[- ]?|dryer[- ]?|drive[- ]?)?felt[- ]?(?:roll|roller|rolls)\b|\bfelt guide|\bfelt stretch/i],
  ["Wire Roll", /\bwire[- ]?(?:roll|roller|rolls)\b|\bforming roll/i],
  ["Breast Roll", /\bbreast[- ]?(?:roll|roller|rolls)\b/i],
  ["Couch Roll", /\bcouch[- ]?(?:roll|roller|rolls)\b/i],
  ["Guide Roll", /\bguide[- ]?(?:roll|roller|rolls)\b/i],
  ["Spreader Roll", /\bspreader[- ]?(?:roll|roller|rolls)\b/i],
  ["Calender Roll", /\bcalend[ae]r[- ]?(?:roll|roller|rolls)\b|\bsoft[- ]?nip|\bsupercalender/i],
  ["Dryer Cylinder", /\bdryer[- ]?(?:cylinder|can|roll)\b|\byankee|\bdrying cylinder/i],
  ["Tumbo / Reel Roll", /\btu[mn]bo\b|\breel[- ]?(?:drum|roll|spool)\b|\bpope[- ]?reel|\bwinder[- ]?(?:drum|roll)/i],
  ["Stretch / Lead Roll", /\bstretch(?:er)?[- ]?roll|\blead[- ]?roll|\bturn(?:ing)?[- ]?roll|\bwrapper roll/i],
  ["Pinch Roller", /\bpinch[- ]?roller?s?\b/i],
  ["Dampening / Printing Roller", /\bdampen(?:ing|er)?\b|\binking roller|\bprinting roller|\bink[- ]?roller|\boffset roller/i],
  ["PU Roller", /\bp\.?u\.?[- ]?(?:roll|roller|rolls|coating|covered)\b|\bpolyurethane[- ]?roll/i],
  ["Ceramic Roll", /\bceramic[- ]?(?:coated|coating|roll|roller)\b/i],
  ["Rubber Roller", /\b(?:rubber|rubberi[sz]ed)[- ]?(?:roll|roller|rolls|coating|covering|covered)\b|\brubber lining/i],
  ["Grooved Roll", /\bgroov(?:ed|ing)[- ]?roll/i],
  ["Roll (type not stated)", /\b(?:roll|roller|rollers|rolls)\b/i],
];
export const JOBS: [string, RegExp][] = [
  ["Recoating", /\bre[- ]?(?:coat|cover|rubber|surface|lining)|\brecoat|\bre-?covering|\brecovering|\bcoating\b|\bcovering\b/i],
  ["Grinding", /\bgrind|\bpolish|\bbuff|\bturning\b|\bskimming\b/i],
  ["Repair", /\brepair|\brefurbish|\brestor|\boverhaul|\bshaft\b.*\brepair|\bjournal\b|\bbearing seat/i],
];
const clean = (s: string) => s.replace(/\s+/g, " ");
export function scan(text: string) {
  const t = clean(text); const rolls: string[] = []; const jobs: string[] = [];
  for (const [n, re] of ROLLS) if (re.test(t) && n !== "Roll (type not stated)") rolls.push(n);
  if (!rolls.length && ROLLS[ROLLS.length - 1][1].test(t)) rolls.push("Roll (type not stated)");
  for (const [n, re] of JOBS) if (re.test(t)) jobs.push(n);
  return { rolls, jobs };
}
function pdfText(file: string): string { try { return execFileSync("pdftotext", ["-l", "3", "-layout", file, "-"], { timeout: 15000, maxBuffer: 4_000_000 }).toString("utf8"); } catch { return ""; } }
const norm = (u: string) => u.replace(/^file:\/\/\//i, "").replace(/%20/g, " ").replace(/\\/g, "/");

async function main() {
  const out = process.argv[2];
  const rows = await query<any>(`
    SELECT e.id, e.enquiry_type, e.source, coalesce(e.subject,'')||' '||coalesce(e.remarks,'') AS txt, coalesce(e.jobwork_types,'') AS jt,
      (SELECT coalesce(string_agg(left(coalesce(m.subject,'')||' '||coalesce(m.body_text,''),3000),' || '),'') FROM (SELECT * FROM emails m WHERE m.enquiry_id=e.id ORDER BY sent_at LIMIT 6) m) AS mails,
      (SELECT coalesce(json_agg(d.url),'[]'::json) FROM (SELECT url FROM documents d WHERE d.enquiry_id=e.id AND d.url ~* '\\.pdf$' ORDER BY id LIMIT 3) d) AS pdfs,
      (SELECT coalesce(string_agg(d.name,' '),'') FROM documents d WHERE d.enquiry_id=e.id) AS dn
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND NOT c.not_a_company
      AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND coalesce(r.roll_type,'')<>'')`);
  const res: any[] = []; let hitMail = 0, hitPdf = 0, hitJob = 0, n = 0;
  for (const r of rows) {
    n++;
    let a = scan(`${r.txt} ${r.dn}`); let src = "subject/file names";
    if (!a.rolls.length) { a = scan(r.mails); src = "mail text"; }
    if (!a.rolls.length || (!a.jobs.length && r.enquiry_type === "jobwork")) {
      let t = ""; for (const u of r.pdfs as string[]) { const p = norm(u); if (fs.existsSync(p)) t += " " + pdfText(p); }
      if (t) { const b = scan(t); if (!a.rolls.length && b.rolls.length) { a = { rolls: b.rolls, jobs: a.jobs.length ? a.jobs : b.jobs }; src = "PDF text"; } else if (!a.jobs.length && b.jobs.length) a = { rolls: a.rolls, jobs: b.jobs }; }
    }
    if (a.rolls.length) { if (src === "PDF text") hitPdf++; else hitMail++; }
    if (a.jobs.length) hitJob++;
    res.push({ id: r.id, type: r.enquiry_type, source: r.source, rolls: a.rolls, jobs: a.jobs, src, hadJobKind: !!r.jt });
  }
  fs.writeFileSync(out, JSON.stringify(res));
  const real = res.filter((x) => !["Tally", "Invoice (Credflow)"].includes(x.source));
  console.log(JSON.stringify({ withoutRoller: rows.length, found_roller_text: hitMail, found_roller_pdf: hitPdf, with_jobkind_found: hitJob, real: real.length, real_found: real.filter((x) => x.rolls.length).length, tally: res.length - real.length, tally_found: res.filter((x) => ["Tally", "Invoice (Credflow)"].includes(x.source) && x.rolls.length).length }));
}
if (process.argv[1] && /roller-guess/.test(process.argv[1])) main().then(() => process.exit(0)).catch((e) => { console.log("ERR", String(e.message).slice(0, 400)); process.exit(1); });
