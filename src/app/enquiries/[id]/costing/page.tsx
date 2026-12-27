import { notFound } from "next/navigation";
import { actingUser } from "@/lib/session";
import { listUsers } from "@/lib/data";
import { ensureFirstColumn, getCosting, listVersions, loadTables } from "@/lib/costDash/store";
import CostingColumns from "@/components/costdash/CostingColumns";
import { headers } from "next/headers";
import { shareKeyOk } from "@/lib/auth";
import { kindOfRoll, pickFromEnquiry } from "@/lib/costDash/fromEnquiry";
import { query } from "@/lib/db";
import { listAddresses } from "@/lib/addresses";
import { readSavedEnquiry } from "@/lib/enquiryReader";
import { docHref } from "@/lib/files";
import { drawingKey, hiddenDrawingKeys, NOT_A_DRAWING_FILE } from "@/lib/hiddenDrawings";
import ClientEnquiryBrief from "@/components/ClientEnquiryBrief";
import NewRollDashboard from "@/components/costdash/NewRollDashboard";
import JobWorkDashboard from "@/components/costdash/JobWorkDashboard";
import NewRollClean from "@/components/costdash/NewRollClean";
import JobWorkClean from "@/components/costdash/JobWorkClean";
import type { JobWorkInput, NewRollInput } from "@/lib/costDash/types";
import type { BarProps } from "@/components/costdash/useCosting";
import { resolveLocation } from "@/lib/clientLocation";

export const dynamic = "force-dynamic";

/** The clean sheet is the costing dashboard. The detailed sheet (every table and formula) is kept in the code but switched off: set this to true to bring it back (it then opens from a "Detailed sheet" button). A backup of the old files is in C:\AshokaRollsackup\costing-detailed-view-2026-11-20. */
const DETAILED_VIEW = false;

/** A saved costing keeps what it has; a box that is still blank there, that nobody typed, takes what the enquiry knows now (an approved costing never changes). */
function fillBlank<T extends object>(saved: T, fresh: T, typed: string[], approved: boolean): T {
  if (approved) return saved;
  const out = { ...saved } as Record<string, unknown>;
  for (const [k, v] of Object.entries(fresh as Record<string, unknown>)) {
    const cur = out[k];
    if ((cur == null || cur === "") && !typed.includes(k) && v != null && v !== "" && typeof v !== "boolean" && typeof v !== "object") out[k] = v;
  }
  return out as T;
}
type SP = Promise<Record<string, string | undefined>>;

/** The costing dashboard of one enquiry roller line. New Roller or Job Work, by the enquiry's type of work. Reads the saved enquiry; nothing is typed again. */
export default async function CostingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = parseInt((await params).id, 10);
  const sp = await searchParams;
  const clean = !DETAILED_VIEW || sp.view === "clean";   // the clean sheet: the costing laid out plainly (and for a phone)
  if (!Number.isInteger(id)) notFound();
  const { me } = await actingUser();
  await readSavedEnquiry(id, { force: sp.reset === "1" }).catch(() => undefined);   // the message and drawings are read once; "read again" reads them afresh
  const latest = await loadTables();
  const rollWanted = sp.roll && /^\d+$/.test(sp.roll) ? parseInt(sp.roll, 10) : null;
  const probe = await pickFromEnquiry(id, rollWanted, latest.tables);
  if (!probe) notFound();
  const rollId = probe.roll?.id ?? null;
  const reset = sp.reset === "1";
  let saved = reset ? null : await getCosting(id, rollId);
  if (saved && saved.kind !== probe.kind) saved = null;
  { const si = (saved?.inputs ?? {}) as { line?: number | null; dia?: number | null; fl?: number | null };
    if (saved && saved.status !== "approved" && si.line == null && si.dia == null && si.fl == null) saved = null; }   // an emptied costing is no costing: fill the sheet from the enquiry again           // the enquiry's type of work changed: start the right dashboard from the enquiry
  // an approved costing is shown with the tables it was approved with, so the number does not move under it
  // ... but roller + coating lines added to the rate card since then are listed too (lines are only ever added at the end, so the ones it was approved with keep their place and their rates)
  const pinned = saved?.status === "approved" ? (await loadTables(saved.table_versions)).tables : null;
  const tables = pinned ? { ...pinned, rateCard: [...pinned.rateCard, ...latest.tables.rateCard.slice(pinned.rateCard.length)] } : latest.tables;
  const p = saved?.status === "approved" ? await pickFromEnquiry(id, rollId, tables) ?? probe : probe;

  const allUsers = await listUsers();
  const approvers = allUsers.filter((u) => u.role === "admin" || /mohit/i.test(u.name)).map((u) => ({ id: u.id, name: u.name }));
  const states = await query<{ roll_id: number; status: string; kind: string; total: number | null }>("SELECT roll_id, status, kind, total FROM enquiry_costings WHERE enquiry_id=$1 AND roll_id IS NOT NULL", [id]).catch(() => []);
  // who the client is: an existing client (in Tally) or a new lead, with how many orders are on file; and the contact persons and cities the app already knows for them
  const cl = (await query<{ id: number; in_tally: boolean; customer_type: string | null; city: string | null; won: number }>(
    "SELECT c.id, c.in_tally, c.customer_type, c.city, (SELECT count(*)::int FROM enquiries w WHERE w.client_id=c.id AND w.status='won' AND w.duplicate_of IS NULL) AS won FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [id]).catch(() => []))[0];
  const eq0 = (await query<{ mid: number | null; d: string | null }>("SELECT sales_manager_id AS mid, enquiry_date::text AS d FROM enquiries WHERE id=$1", [id]).catch(() => []))[0];
  const enqEdit = { managerId: eq0?.mid ?? null, managers: allUsers.filter((u) => u.role === "sales" || u.name === "Mohit" || u.id === eq0?.mid).map((u) => ({ id: u.id, name: u.name })), dateIso: eq0?.d ? eq0.d.slice(0, 10) : null };   // the sheet's enquiry fields can be changed right on it
  const clientKind = cl ? (cl.in_tally ? "Client" : "Lead") : undefined;   // a client = in Tally; every other company is a lead
  const contactOptions: string[] = [];
  if (cl) {
    const names = (await query<{ name: string }>("SELECT DISTINCT name FROM contacts WHERE client_id=$1 AND COALESCE(name,'')<>'' ORDER BY name LIMIT 8", [cl.id]).catch(() => [])).map((x) => x.name);
    const cities = [...new Set([cl.city, ...(await listAddresses(cl.id).catch(() => [])).map((a) => a.city)].map((x) => (x ?? "").trim()).filter(Boolean))].slice(0, 5);
    for (const c of cities) contactOptions.push(c);
    for (const n of names) { contactOptions.push(n); if (cities[0]) contactOptions.push(`${n}, ${cities[0]}`); }
  }
  { const rl = await resolveLocation(id).catch(() => null); if (rl?.text) contactOptions.unshift(rl.text);   // where the company is (Tally / earlier quotation / web) is always offered
    const sib = await query<{ c: string }>("SELECT DISTINCT inputs->>'contact' AS c FROM enquiry_costings WHERE enquiry_id=$1::int AND COALESCE(inputs->>'contact','')<>''", [id]).catch(() => []); for (const s of sib) contactOptions.unshift(s.c); }
  // the drawings kept with the enquiry (linked files and mail attachments), so the clean sheet can open them
  const drawings: { name: string; href: string; key: string }[] = [];
  if (clean) {
    const hid = await hiddenDrawingKeys(id).catch(() => new Set<string>());
    const dr = await query<{ name: string | null; url: string }>(
      `SELECT name, url FROM (SELECT d.name, d.url, CASE WHEN d.kind='drawing' THEN 0 ELSE 1 END AS pri, d.id AS o FROM documents d WHERE d.enquiry_id=$1 AND d.kind IN ('drawing','enquiry','other') AND d.name ~* '\\.(pdf|png|jpe?g|tiff?|webp)$' AND d.name !~* '(logo|signature|ARLLP|banner|facebook|linkedin|twitter|instagram)'
       UNION ALL SELECT a.filename, a.saved_path, 1, 0 FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.enquiry_id=$1 AND a.saved_path IS NOT NULL AND a.filename ~* '\\.(pdf|png|jpe?g|tiff?|webp)$' AND COALESCE(a.size,100000) >= 20000 AND ${NOT_A_DRAWING_FILE}) x ORDER BY pri, o DESC LIMIT 12`, [id]).catch(() => []);
    const seen = new Set<string>();
    for (const d of dr) { const h = docHref(d.url), k = drawingKey(d.url); if (h && !seen.has(k) && !hid.has(k)) { seen.add(k); drawings.push({ name: d.name ?? "Drawing", href: h, key: k }); } }
  }
  const bar: BarProps = {
    kind: probe.kind, enquiryId: id, rollId, sources: p.sources, clientKind, enqEdit, contactOptions: [...new Set(contactOptions)],
    rolls: probe.rolls.map((r) => {
      const st = states.find((x) => x.roll_id === r.id && x.kind === kindOfRoll(r, probe.enquiry.enquiry_type));
      return { id: r.id, label: `Roller line ${r.line_no}: ${[r.roll_type, r.dia && r.fl ? `${r.dia} x ${r.fl}` : ""].filter(Boolean).join(", ") || "no details"}`,
        short: [(r.roll_type ?? "").replace(/\s+roll(er)?s?\s*$/i, "").slice(0, 22), r.dia && r.fl ? `${r.dia}x${r.fl}` : ""].filter(Boolean).join(" ") || `Line ${r.line_no}`,
        status: (st?.status === "approved" ? "approved" : st ? "draft" : "none") as "none" | "draft" | "approved", need: !st || st.total == null };
    }),
    initialStatus: saved?.status ?? "none", approvedBy: saved?.approved_by_name ?? null, approvedAt: saved?.approved_at ?? null, approvedTotal: saved?.approved_total ?? null,
    canApprove: me?.role === "admin", hasSaved: !!saved, clean, canSwitchView: DETAILED_VIEW, drawings,
    approvers: approvers, defaultApprover: (approvers.find((u) => /^mohit/i.test(u.name)) ?? approvers.find((u) => u.id === me?.id) ?? approvers[0])?.id ?? null,
    approvedAtTxt: saved?.approved_at ? new Date(saved.approved_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) : null,
  };
  // the client and enquiry details always come from the enquiry as it is now; everything else from the saved costing when there is one
  const typed = saved?.typed ?? [];
  // contact / city and drawing no. can be typed on the sheet: what was typed stays; the rest follows the enquiry
  const own = (saved?.inputs ?? {}) as { contact?: string; drawingNo?: string };
  const header = { client: p.newRoll.client, contact: typed.includes("contact") ? own.contact ?? "" : p.newRoll.contact, enquiryNo: p.newRoll.enquiryNo, salesManager: p.newRoll.salesManager,
    drawingNo: typed.includes("drawingNo") ? own.drawingNo ?? "" : p.newRoll.drawingNo };
  const NR = clean ? NewRollClean : NewRollDashboard, JW = clean ? JobWorkClean : JobWorkDashboard;
  const approvedNow = saved?.status === "approved";
  const nrInit = saved ? fillBlank({ ...(saved.inputs as NewRollInput), ...header, ...(!approvedNow && ((saved.inputs as NewRollInput).rulesV ?? 0) >= 1 ? { rulesV: 2 } : {}) }, p.newRoll, typed, !!approvedNow) : p.newRoll;
  const jwInit = saved ? fillBlank({ ...(saved.inputs as JobWorkInput), ...header }, p.jobWork, typed, !!approvedNow) : p.jobWork;
  // a costing that has been kept, approved or quoted opens as columns (Costing 1, 2, 3 ...); the full sheet is one button away. One still being made opens as the sheet
  let kept = saved ? await listVersions(id, rollId) : [];
  const onQuote = saved && !kept.length && rollId != null ? (await query("SELECT 1 FROM quote_lines l JOIN quotes q ON q.id=l.quote_id WHERE q.enquiry_id=$1 AND l.roll_id=$2 AND NOT q.is_test LIMIT 1", [id, rollId])).length > 0 : false;
  if (saved && sp.full !== "1" && sp.reset !== "1" && (kept.length > 0 || approvedNow || onQuote || sp.cols === "1")) {
    // Costing 1 is the saved figures themselves: rules or rates changed since must not alter what was saved and quoted
    if (!kept.length) { await ensureFirstColumn(id, rollId, me?.id ?? null); kept = await listVersions(id, rollId); }
    const own2 = (probe.kind === "new_roll" ? nrInit : jwInit) as { line: number | null; dia: number | null; fl: number | null };
    const rc = own2.line != null ? tables.rateCard[own2.line] : undefined;
    return (
      <div className="mx-auto max-w-[1500px]">
        <CostingColumns key={`col-${id}-${rollId}`} mdLink={shareKeyOk(await headers())} kind={probe.kind} tables={tables} initial={probe.kind === "new_roll" ? nrInit : jwInit} initialTyped={typed} bar={bar} company={header.client}
          roller={[rc?.roller, own2.dia && own2.fl ? `${own2.dia} × ${own2.fl} mm` : "", rc?.coating, probe.kind === "new_roll" ? "New roller" : "Job work"].filter(Boolean).join(" · ")} />
        <ClientEnquiryBrief enquiryId={id} />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[1500px]">
      {probe.kind === "new_roll"
        ? <NR key={`nr-${id}-${rollId}-${reset}-${clean}`} tables={tables} initial={nrInit} initialTyped={typed} bar={bar} picked={p.pickedNote} />
        : <JW key={`jw-${id}-${rollId}-${reset}-${clean}`} tables={tables} initial={jwInit} initialTyped={typed} bar={bar} picked={p.pickedNote} />}
      <ClientEnquiryBrief enquiryId={id} />
      <div className="mt-2 text-[12px] text-stone-600">
        {kept.length ? <a className="mr-4 font-semibold underline" href={`/enquiries/${id}/costing${rollId ? `?roll=${rollId}` : ""}`}>← Back to the columns view</a> : null}
        {saved ? <a className="underline" href={`/enquiries/${id}/costing?${rollId ? `roll=${rollId}&` : ""}${clean ? "view=clean&" : ""}reset=1`} title="Throws away what was typed on this costing and reads the enquiry again">Read the enquiry again (clears typed values)</a> : null}
      </div>
    </div>
  );
}
