import { notFound, redirect } from "next/navigation";
import MadeFromBox from "@/components/MadeFromBox";
import { loadTables } from "@/lib/costDash/store";
import { pickFromEnquiry } from "@/lib/costDash/fromEnquiry";
import { getEnquiry } from "@/lib/data";
import { one, query } from "@/lib/db";
import { fmtQuoteNo, nextQuoteNumber, parseNo, suggestQuotePrefix, transactionNo } from "@/lib/quoteNo";
import { NOT_BLANK_ROLL } from "@/lib/blankRoll";
import QuoteDoc, { type CostingLite, type Snap } from "@/components/QuoteDoc";
import QuoteActions from "@/components/QuoteActions";
import { ensureQuoteExtras } from "@/lib/quoteExtras";
import { quoteBarData } from "@/lib/quoteBar";
import { PageHead } from "@/components/ui";
import { billNames } from "@/lib/names";
import { parseQuoteHead } from "@/lib/quoteFromText";
import { suggestUnit } from "@/lib/unitPick";
import { ensureLocation } from "@/lib/companyLocation";
import { addrLabel, listAddresses, placeOf } from "@/lib/addresses";

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const id = parseInt((await params).id, 10);
  const sp = await searchParams;
  const e = await getEnquiry(id);
  if (!e) notFound();

  const [rolls, rates, steel, units, settings, contact, client] = await Promise.all([
    query(`SELECT id, roll_type, coating, our_coating, qty, dia, fl, shell_od, shell_thk, bearing_no, sleeve, bearing_centre, shaft_od, shaft_len, journal_lens, construction, roll_material, shell_material, rate_sqcm, price_each, dyn_balancing, coating_thickness, hardness, other_spec FROM enquiry_rolls WHERE enquiry_id=$1 AND ${NOT_BLANK_ROLL()} ORDER BY line_no`, [id]),
    query("SELECT id, work_type, section, roll_type, coating, thickness, hardness, min_rate, std_rate, rate_unit, dia_from, dia_to FROM rate_card ORDER BY id"),
    query("SELECT kind, label, rs_per_kg FROM steel_rates ORDER BY kind, rs_per_kg"),
    query("SELECT id, name, address, gst_no, email FROM units ORDER BY id"),
    query<{ key: string; value: string }>("SELECT key, value FROM settings"),
    one<{ name: string | null; salutation: string | null }>("SELECT c.name, c.salutation FROM contacts c JOIN enquiries e ON e.contact_id=c.id WHERE e.id=$1", [id]),
    one<{ client_code: string | null; name: string; in_tally: boolean; tally_name: string | null; serviced_from: string | null; state: string | null; city: string | null; address: string | null }>("SELECT client_code, name, in_tally, tally_name, serviced_from, state, city, address FROM clients WHERE id=$1", [e.client_id]),
  ]);
  const st = Object.fromEntries(settings.map((s) => [s.key, s.value]));

  const reviseId = sp.revise ? parseInt(sp.revise, 10) : null;
  // a quotation was already made for this enquiry (for example before the costing was revised): the next one is its revision, with the same number, not a new quotation that clashes with it
  if (!sp.revise && !sp.edit && !sp.err && !sp.new && !sp.newroll) {
    const last = await one<{ id: number }>("SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status NOT IN ('rejected') ORDER BY revision DESC, id DESC LIMIT 1", [id]);
    if (last) redirect(`/enquiries/${id}/quote?revise=${last.id}`);
  }
  const editId = sp.edit ? parseInt(sp.edit, 10) : null;
  const baseId = editId ?? reviseId;
  const base = baseId ? await one<{ enquiry_id: number; quote_no: string; unit_id: number | null; attn: string | null; salutation: string | null; status: string; sent_at: string | null; quote_date: string | null;
    bill_to_name: string | null; bill_to_place: string | null; validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; extra_terms: string | null; gst_terms: string | null;
    internal_notes: string | null; sales_name: string | null; sales_phone: string | null; editor: Snap | null; pdf_url: string | null; revision: number; revision_reason: string | null }>(
    `SELECT enquiry_id, quote_no, unit_id, attn, salutation, status, sent_at::text AS sent_at, quote_date::text AS quote_date, bill_to_name, bill_to_place, validity, delivery, rate_terms, payment_terms, extra_terms, gst_terms,
            internal_notes, sales_name, sales_phone, editor, pdf_url, revision, revision_reason FROM quotes WHERE id=$1`, [baseId!]) : undefined;
  if (baseId && (!base || base.enquiry_id !== id)) notFound();
  const madeFrom = editId ? (await one<{ made_from: string | null }>("SELECT made_from FROM quotes WHERE id=$1", [editId]))?.made_from ?? null : null;
  if (editId && base && (base.sent_at || base.status === "sent")) redirect(`/quotes/${editId}?err=${encodeURIComponent("This quotation was already sent. Use Revise to make a corrected version.")}`);
  const revised = reviseId && base ? base : undefined;
  // what the editor starts from: its saved state, or (for older quotations) the saved columns
  const today = new Date().toISOString().slice(0, 10);
  let snapshot: Snap | null = null;
  if (base) {
    const t = (v: string | null | undefined, d = "") => ({ on: !!(v ?? d), v: v ?? d });
    // a quotation that came in from a PDF has no saved editor state: take its addressee and terms from the words printed on it
    const pdfText = !base.editor && base.pdf_url ? (await one<{ t: string | null }>("SELECT text_content AS t FROM email_attachments WHERE saved_path=$1 AND text_content IS NOT NULL LIMIT 1", [base.pdf_url]))?.t : null;
    const ph = pdfText ? parseQuoteHead(pdfText) : null;
    if (ph) {
      base.bill_to_name = base.bill_to_name ?? ph.name; base.bill_to_place = base.bill_to_place ?? ph.place; base.attn = base.attn ?? ph.attn;
      base.validity = base.validity ?? ph.validity; base.delivery = base.delivery ?? ph.delivery; base.rate_terms = base.rate_terms ?? ph.rate; base.payment_terms = base.payment_terms ?? ph.payment; base.gst_terms = base.gst_terms ?? ph.gst;
    }
    snapshot = base.editor ? { ...base.editor } : {
      billName: base.bill_to_name ?? undefined, addrPlace: base.bill_to_place ?? undefined, showAddr: !!base.bill_to_place, attn: base.attn ?? undefined, attnOn: !!base.attn, salutation: base.salutation ?? undefined,
      unitId: base.unit_id, date: sp.today && !editId ? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : base.quote_date ?? undefined, notes: base.internal_notes ?? undefined, sales: base.sales_name ?? undefined, salesPhone: base.sales_phone ?? undefined, extraTerm: base.extra_terms ?? undefined,
      terms: { Validity: t(base.validity, "15 Days."), Delivery: t(base.delivery, "At earliest"), Rate: t(base.rate_terms), Payment: t(base.payment_terms, "100% against P.I."), GST: t(base.gst_terms, "18% Extra") },
    };
    if (reviseId) snapshot.date = today; // a revision is dated today
  }

  // a roll costed on the costing sheet arrives here with its inputs: it becomes the first line, the worksheet open under it
  if (!snapshot && sp.newroll) {
    try {
      const f = JSON.parse(Buffer.from(String(sp.newroll), "base64").toString("utf8")) as Record<string, string>;
      snapshot = { lines: [{ kind: "new", roller: f.roller ?? "", coating: f.coating ?? "", dia: f.dia ?? "", fl: f.fl ?? "", qty: f.qty || "1", od: f.od ?? "", thk: f.thk ?? "", bearingNo: f.bearingNo ?? "",
        pipeLen: f.pipeLen || f.fl || "", pipeRate: f.pipeRate ?? "", castingKg: f.castingKg ?? "", castingRate: f.castingRate ?? "", shaftDia: f.shaftDia ?? "", shaftLen: f.shaftLen ?? "", shaftRate: f.shaftRate ?? "",
        machining: f.machining ?? "", sub1: f.sub1 ?? "", sub2: f.sub2 ?? "", sub3: f.sub3 ?? "", marginPct: f.marginPct || "40", rateMode: "manual", rate: f.coatRate ?? "", price: "", costOpen: true }] as never };
    } catch { /* an unreadable link just opens the normal editor */ }
  }

  const lastUnit = await one<{ unit_id: number | null }>(
    "SELECT q.unit_id FROM quotes q JOIN enquiries e2 ON e2.id=q.enquiry_id WHERE e2.client_id=$1 AND q.unit_id IS NOT NULL ORDER BY q.quote_date DESC, q.id DESC LIMIT 1", [e.client_id]);
  const mailPlaces = await one<{ t: string | null }>(
    "SELECT string_agg(subject, ' ') AS t FROM (SELECT subject FROM emails WHERE client_id=$1 ORDER BY sent_at DESC LIMIT 25) s", [e.client_id]);
  // the unit: its invoices first; if there are none and the app holds no location for the company, where it is is looked up on the web once and kept
  const invUnits = await query<{ unit_id: number | null; n: number }>("SELECT i.unit_id, count(*)::int AS n FROM invoices i JOIN enquiries e3 ON e3.id=i.enquiry_id WHERE e3.client_id=$1 AND i.unit_id IS NOT NULL GROUP BY 1", [e.client_id]).catch(() => []);
  const where = { ...client! } as { city?: string | null; state?: string | null; address?: string | null; name?: string | null };
  if (!invUnits.length && !where.city && !where.state && !(where.address ?? "").trim()) {
    const loc = await ensureLocation(e.client_id, client!.name).catch(() => null);
    if (loc) { where.city = loc.city; where.state = loc.state; }
  }
  const unitPick = suggestUnit(units as { id: number; name: string }[], { ...client!, ...where, address: [where.address, mailPlaces?.t, (e as unknown as { subject?: string }).subject].filter(Boolean).join(" ") }, lastUnit?.unit_id ?? null, invUnits);
  const addrs = await listAddresses(e.client_id);
  // suggestions from what the app already holds for this company: the town on earlier quotations and invoices, and who it was addressed to (contacts, earlier quotations, PIs, mails)
  const nk = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const placeSug = await query<{ place: string; src: string }>(
    `SELECT place, src FROM (
       SELECT q.bill_to_place AS place, 'earlier quotation' AS src, max(q.quote_date) AS d FROM quotes q JOIN enquiries x ON x.id=q.enquiry_id WHERE x.client_id=$1 AND COALESCE(q.bill_to_place,'')<>'' AND NOT q.is_test GROUP BY 1
       UNION ALL SELECT i.place_of_supply, 'earlier invoice', max(i.invoice_date) FROM invoices i JOIN enquiries x ON x.id=i.enquiry_id WHERE x.client_id=$1 AND COALESCE(i.place_of_supply,'')<>'' GROUP BY 1
     ) y ORDER BY d DESC NULLS LAST LIMIT 10`, [e.client_id]).catch(() => []);
  // the first distinctive word of the company ("tonza" for Tonza Paper LLP): a contact or sender whose address does not carry it, and that was picked up from a broadcast mail or a reply header, is another company's person
  const cTok = ((client as { name?: string } | null | undefined)?.name ?? "").toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length >= 4 && !/^(paper|papers|mill|mills|private|limited|industries|board|boards|kraft|packaging|enterprises)$/.test(w)) ?? "";
  const attnRaw = await query<{ name: string; note: string }>(
    `SELECT name, note FROM (
       SELECT ct.name, COALESCE(NULLIF(ct.designation,''),'contact') AS note, 1 AS pri FROM contacts ct WHERE ct.client_id=$1 AND COALESCE(ct.name,'')<>'' AND COALESCE(ct.email,'') !~* '(mailer-daemon|postmaster|no-?reply)' AND NOT (COALESCE(ct.designation,'') ~* '^on .*(wrote|marketing - ashoka| at [0-9])' AND lower(COALESCE(ct.email,'')) NOT LIKE '%' || $2 || '%') AND (ct.is_primary OR lower(COALESCE(ct.email,'')) LIKE '%' || $2 || '%' OR (SELECT count(*) FROM contacts z WHERE z.client_id=$1) <= 8)
       UNION ALL SELECT q.attn, 'earlier quotation', 2 FROM quotes q JOIN enquiries x ON x.id=q.enquiry_id WHERE x.client_id=$1 AND COALESCE(q.attn,'')<>'' AND NOT q.is_test
       UNION ALL SELECT pi.attn, 'earlier PI', 3 FROM proforma_invoices pi JOIN enquiries x ON x.id=pi.enquiry_id WHERE x.client_id=$1 AND COALESCE(pi.attn,'')<>''
       UNION ALL SELECT m.from_name, 'wrote to us', 4 FROM emails m WHERE m.client_id=$1 AND m.direction='in' AND COALESCE(m.from_name,'')<>'' AND lower(COALESCE(m.from_addr,'')) LIKE '%' || $2 || '%' AND m.from_name !~* '(ashoka|noreply|no-reply|mailer|info@|sales@)'
     ) z ORDER BY pri LIMIT 60`, [e.client_id, cTok]).catch(() => [] as { name: string; note: string }[]);
  // the roller line of the costing sheet's rate card for each roll, picked the way the costing picks it (the same rule, the same table)
  const costT = (await loadTables()).tables;
  const rollLines: Record<number, number | null> = {};
  // the line saved on the costing in use wins (that is what was costed); only a roll with no saved costing is matched from the enquiry's words
  const savedLines = await query<{ roll_id: number | null; line: string | null }>("SELECT roll_id, inputs->>'line' AS line FROM enquiry_costings WHERE enquiry_id=$1", [id]).catch(() => [] as { roll_id: number | null; line: string | null }[]);
  for (const r of rolls as unknown as { id: number }[]) {
    const sl = savedLines.find((x) => x.roll_id === r.id) ?? (savedLines.length === 1 && savedLines[0].roll_id == null ? savedLines[0] : undefined);
    const n = sl?.line != null && sl.line !== "" ? Number(sl.line) : NaN;
    rollLines[r.id] = Number.isInteger(n) && n >= 0 && n < costT.rateCard.length ? n : (await pickFromEnquiry(id, r.id, costT).catch(() => null))?.newRoll.line ?? null;
  }
  const clientRolls = await query<{ roll_type: string; dia: number | null }>(
    "SELECT r.roll_type, r.dia FROM enquiry_rolls r JOIN enquiries x ON x.id=r.enquiry_id WHERE x.client_id=$1 AND x.id<>$2 AND COALESCE(r.roll_type,'')<>'' ORDER BY x.id DESC LIMIT 12", [e.client_id, id]).catch(() => [] as { roll_type: string; dia: number | null }[]);
  const msgRow = await one<{ client_message: string | null }>("SELECT client_message FROM enquiries WHERE id=$1", [id]).catch(() => null);
  const msgAttn = (msgRow?.client_message ?? "").match(/kind\s+att(?:n|ention)\.?\s*[-:–.]*\s*([^\n,;]{3,50})/i)?.[1]?.trim().replace(/[.\s]+$/, "") ?? "";
  if (msgAttn) attnRaw.unshift({ name: msgAttn, note: "named in the enquiry message" });
  const seenAttn = new Set<string>();
  const attnOptions = attnRaw.filter((a) => { const k = nk(a.name); if (k.length < 3 || seenAttn.has(k)) return false; seenAttn.add(k); return true; }).slice(0, 14);
  const enqAddrId = (e as unknown as { address_id?: number | null }).address_id ?? null;
  const addrDefault = addrs.find((a) => a.id === enqAddrId) ?? addrs[0];
  const people = await query<{ name: string; phone: string | null }>("SELECT name, phone FROM app_users WHERE active AND role IN ('sales','admin') ORDER BY name");
  const termsHint = (await one<{ t: Record<string, string | null> | null }>("SELECT terms_hint AS t FROM enquiries WHERE id=$1", [id]))?.t ?? null;
  const salesDefault = (await one<{ name: string }>("SELECT u.name FROM enquiries x JOIN app_users u ON u.id=x.sales_manager_id WHERE x.id=$1", [id]))?.name ?? "";
  await ensureQuoteExtras();
  const lastFx = (await query<{ r: string }>("SELECT fx_rate::float8::text AS r FROM quotes WHERE currency='USD' AND fx_rate IS NOT NULL ORDER BY id DESC LIMIT 1"))[0]?.r ?? "";
  const storedLines = baseId && !snapshot?.lines?.length ? await query<{ description: string; qty: number; unit_price: number; roll_id: number | null }>("SELECT description, qty, unit_price::float8 AS unit_price, roll_id FROM quote_lines WHERE quote_id=$1 ORDER BY line_no", [baseId!]) : undefined;
  // the costing dashboard's saved numbers for this enquiry's roller lines (a NEW quotation starts from them)
  const costings: CostingLite[] = editId ? [] : (await query<{ roll_id: number | null; kind: "new_roll" | "job_work"; total: number | null; result: Record<string, unknown>; inputs: Record<string, unknown> }>(
    "SELECT roll_id, kind, total, result, inputs FROM enquiry_costings WHERE enquiry_id=$1", [id]).catch(() => [])).map((c) => {
    const r = c.result as { line?: { roller: string; coating: string; thickness?: string | null } | null; od?: number | null; finishedOd?: number | null; pt?: number | null; shaftOd?: number | null; coatRate?: number | null; flags?: [boolean, boolean, boolean]; grindRate?: number | null; repairCost?: number | null; repair?: { type: string } | null; sides?: number | null };
    const inp = c.inputs ?? {}, nz = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    return { roll_id: c.roll_id, kind: c.kind, total: nz(inp.quotedPrice) ?? nz(inp.finalPrice) ?? c.total, line: r.line ? { roller: r.line.roller, coating: r.line.coating, thickness: r.line.thickness ?? null } : null,
      od: (r as { quoteOd?: number | null }).quoteOd ?? nz(inp.pipeOdOv) ?? r.finishedOd ?? r.od ?? null, pt: r.pt ?? null, shaftOd: r.shaftOd ?? null, coatRate: r.coatRate ?? null,
      dia: nz(inp.dia), fl: nz(inp.fl), qty: nz(inp.qty), coatThk: (r as { coatThk?: number | null }).coatThk ?? nz(inp.coatThk), shaftLen: (r as { shaftLen?: number | null }).shaftLen ?? nz(inp.shaftLen), bearingNo: String(inp.bearingNo ?? ""), bearingCentre: nz(inp.bearingCentre), pipeMetal: String(inp.pipeMetal ?? ""), pipeCI: (r as { decided?: { pipe?: string } }).decided?.pipe === "Cast iron",
      flags: r.flags ?? null, grindRate: r.grindRate ?? null, repairCost: r.repairCost ?? null, repairType: r.repair?.type ?? null, sides: r.sides ?? null, cambering: String(inp.cambering ?? "") };
  });
  // which manufacturing points this job needs, from the metals decided on the costing sheet: a Cast iron pipe takes bolted flanges (no gudgeons, no shaft); a Steel pipe takes gudgeons and a shaft
  const metals = await query<{ p: string | null; f: string | null; h: string | null }>("SELECT result->'decided'->>'pipe' AS p, inputs->>'flangeMetal' AS f, COALESCE(NULLIF(inputs->>'hubMetal',''), CASE WHEN inputs->>'shrinkHub'='true' THEN 'Steel' ELSE 'Cast iron' END) AS h FROM enquiry_costings WHERE enquiry_id=$1 AND kind='new_roll'", [id]).catch(() => []);
  const pipes = metals.map((x) => x.p).filter((x): x is string => x === "Cast iron" || x === "Steel");
  const flgText = metals.some((x) => x.p === "Cast iron" && x.f === "Cast iron") ? "C.I. Bolted Flange" : "C.S Bolted Flange";
  const gudText = metals.some((x) => x.p === "Steel" && x.h === "Steel") ? "C.S Hub/Gudgeons" : "C I Hub/Gudgeons,";
  const anyCI = pipes.includes("Cast iron"), anySteel = pipes.includes("Steel");
  const mfgNeed = pipes.length ? { flg: anyCI, gud: anySteel, jour: anySteel, ciOnly: anyCI && !anySteel, steelOnly: anySteel && !anyCI, flgText, gudText } : undefined;
  // a revision always keeps the series and number of the ORIGINAL quotation of this enquiry; only the revision count changes
  const origNo = reviseId && base ? ((await one<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision, id LIMIT 1", [id]))?.quote_no ?? base.quote_no) : base?.quote_no;
  const parsedNo = base ? parseNo(origNo) : null;
  let prefix = base ? (parsedNo?.prefix ?? origNo!.replace(/\d+(?:-Q)?$/, "")) : await suggestQuotePrefix(client!.name, client!.client_code, new Date(), e.client_id);
  let next = base ? (parsedNo?.n ?? parseInt(origNo!.match(/(\d+)(?:-Q)?$/)?.[1] ?? "1", 10)) : await nextQuoteNumber(new Date(), prefix);
  // a job that already has a number (its PI made first) keeps it: the quotation is M092-Q beside the PI M092-PI
  let fromTxn = false;
  if (!base) { const t = await transactionNo(id); if (t) { prefix = t.prefix; next = t.n; fromTxn = true; } }

  return (
    <>
      <PageHead
        title={editId && base ? `Edit ${base.quote_no}` : revised ? `Revise ${origNo}` : "New quotation"}
        sub={`${e.client_name} · ${client!.in_tally ? `Client, in Tally as ${client!.tally_name || client!.name}` : "Lead (not in Tally yet)"}`}
      />
      {sp.err && <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{sp.err}{(sp as Record<string, string | undefined>).errq ? <> <a className="font-bold underline" href={`/quotes/${(sp as Record<string, string | undefined>).errq}`} target="_blank" rel="noreferrer">Open that quotation</a></> : null}</div>}
      {editId && base && (await (async () => { const bd = await quoteBarData(editId); return bd ? <QuoteActions d={bd} /> : null; })())}
      {editId && base ? <div className="mb-3"><MadeFromBox quoteId={editId} value={madeFrom} /></div> : null}
      <QuoteDoc
        lastFx={lastFx}
        enquiryId={id}
        enquiryType={String((e as unknown as { enquiry_type?: string }).enquiry_type ?? "")}
        workKind={String((e as unknown as { jobwork_types?: string }).jobwork_types ?? "")}
        reviseOf={reviseId}
        reviseNo={revised ? origNo ?? revised.quote_no : null}
        prefix={prefix}
        nextNumber={next}
        fromTxn={fromTxn}
        rolls={rolls as never}
        rates={rates as never}
        steel={steel as never}
        units={units as never}
        clientName={e.client_name}
        billNames={await billNames(e.client_id)}
        addresses={(() => { const base = addrs.map((a) => ({ label: addrLabel(a), place: placeOf(a) ?? "" })); const have = new Set(base.map((a) => nk(a.place))); const more = placeSug.filter((x) => { const k = nk(x.place); if (!k || have.has(k)) return false; have.add(k); return true; }).map((x) => ({ label: `${x.place} (${x.src})`, place: x.place })); return [...base, ...more]; })()}
        attnOptions={attnOptions}
        clientRolls={clientRolls}
        costRateCard={costT.rateCard}
        rollLines={rollLines}
        addressPlace={placeOf(addrDefault) ?? ""}
        attn={revised?.attn ?? contact?.name ?? msgAttn ?? ""}
        salutation={contact?.salutation ?? "Dear Sir,"}
        unitId={revised?.unit_id ?? unitPick.id}
        unitWhy={revised?.unit_id ? "" : unitPick.why}
        people={people}
        salesDefault={salesDefault}
        termsHint={termsHint}
        stored={storedLines}
        costings={costings}
        mfgNeed={mfgNeed}
        editId={editId}
        editNo={editId ? base?.quote_no ?? null : null}
        snapshot={snapshot}
        askReason={!!reviseId || (!!editId && (base?.revision ?? 0) > 0)}
        revisionReason={editId ? base?.revision_reason ?? "" : ""}
        savedBanner={editId && sp.saved ? { pdf: `/quotes/${editId}/pdf`, page: `/quotes/${editId}` } : null}
      />
    </>
  );
}
