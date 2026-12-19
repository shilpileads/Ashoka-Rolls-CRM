"use server";
import { rememberName } from "./names";
import { saveQuoteExtras } from "./quoteExtras";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { one, query, run } from "./db";
import { applyAssignedDate } from "./assignDate";
import { actingUser } from "./session";
import { isApprover, COOKIE, verifySession } from "./auth";
import { financialYear, fmtQuoteNoQ, nextQuoteNumber, noBase, purgeDraftsOfDeleted } from "./quoteNo";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
};
const num = (f: FormData, k: string) => {
  const v = s(f, k);
  if (v === null) return null;
  const x = parseFloat(v.replace(/,/g, ""));
  return Number.isFinite(x) ? x : null;
};
const uid = async () => (await actingUser()).me?.id ?? null;

async function log(enquiryId: number, action: string, detail?: string) {
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,$3,$4)", [enquiryId, await uid(), action, detail ?? null]);
  // every action that is logged also brings the enquiry's journey up to date, so no list or tile can disagree with the records
  const { syncEnquiry } = await import("./journeySync");
  await syncEnquiry(enquiryId).catch(() => undefined);
}

export async function setActingUser(f: FormData) {
  if (verifySession((await cookies()).get(COOKIE)?.value)) redirect(String(f.get("back") ?? "/"));   // a person who signed in cannot switch to someone else
  (await cookies()).set("uid", String(f.get("uid") ?? ""), { path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect(String(f.get("back") ?? "/"));
}

export async function createEnquiry(f: FormData) {
  let clientId = num(f, "client_id");
  const newName = s(f, "new_client_name") ?? s(f, "client_id_name");
  if (!clientId) {
    if (!newName) throw new Error("Choose a client or enter a new client name");
    const ex = await one<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [newName]);
    clientId =
      ex?.id ??
      (await one<{ id: number }>(
        "INSERT INTO clients (name, city, state, industry, customer_type, market_type) VALUES ($1,$2,$3,$4,'New Prospect','Domestic') RETURNING id",
        [newName, s(f, "city"), s(f, "state"), s(f, "industry")],
      ))!.id;
  }
  let contactId: number | null = null;
  const cName = s(f, "contact_name");
  if (cName || s(f, "contact_email")) {
    contactId = (await one<{ id: number }>(
      "INSERT INTO contacts (client_id,name,designation,email,phone,is_primary) VALUES ($1,$2,$3,$4,$5,true) RETURNING id",
      [clientId, cName, s(f, "contact_designation"), s(f, "contact_email"), s(f, "contact_phone")],
    ))!.id;
  }
  const fy = financialYear();
  const cnt = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
  const enquiryNo = `AR/ENQ/${fy}/${String((cnt?.n ?? 0) + 1).padStart(4, "0")}`;
  const type = s(f, "enquiry_type") ?? "jobwork";
  const e = (await one<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, client_id, contact_id, enquiry_date, source, email_link, enquiry_type, jobwork_types, subject,
                            sales_manager_id, missing_details, remarks)
     VALUES ($1,$2,$3,COALESCE($4::date, current_date),$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [enquiryNo, clientId, contactId, s(f, "enquiry_date"), s(f, "source"), s(f, "email_link"), type,
     type === "jobwork" ? s(f, "jobwork_types") : null, s(f, "subject"), num(f, "sales_manager_id"),
     s(f, "missing_details"), s(f, "remarks")],
  ))!.id;

  await applyAssignedDate(e, f);
  if (s(f, "roll_type") || num(f, "dia")) {
    await run(
      `INSERT INTO enquiry_rolls (enquiry_id, line_no, section, roll_type, coating, qty, dia, fl, drawing_no, drawing_link)
       VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [e, s(f, "section"), s(f, "roll_type"), s(f, "coating"), num(f, "qty") ?? 1, num(f, "dia"), num(f, "fl"), s(f, "drawing_no"), s(f, "drawing_link")],
    );
  }
  await log(e, "Enquiry created", enquiryNo);
  redirect(`/enquiries/${e}`);
}

export async function addRoll(f: FormData) {
  const eid = num(f, "enquiry_id")!;
  const ln = await one<{ n: number }>("SELECT COALESCE(max(line_no),0)::int+1 AS n FROM enquiry_rolls WHERE enquiry_id=$1", [eid]);
  await run(
    `INSERT INTO enquiry_rolls (enquiry_id,line_no,section,roll_type,coating,qty,dia,fl,drawing_no,drawing_link,camber,shell_od,shell_thk,bearing_no,bearing_centre,other_spec)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [eid, ln!.n, s(f, "section"), s(f, "roll_type"), s(f, "coating"), num(f, "qty") ?? 1, num(f, "dia"), num(f, "fl"), s(f, "drawing_no"), s(f, "drawing_link"),
     s(f, "camber"), num(f, "shell_od"), num(f, "shell_thk"), s(f, "bearing_no"), num(f, "bearing_centre"), s(f, "other_spec")],
  );
  await log(eid, "Roll added", s(f, "roll_type") ?? "");
  redirect(`/enquiries/${eid}`);
}

export async function updateEnquiry(f: FormData) {
  const id = num(f, "id")!;
  await run(
    "UPDATE enquiries SET sales_manager_id=$2, next_followup=$3::date, missing_details=$4, details_asked=$5, remarks=$6 WHERE id=$1",
    [id, num(f, "sales_manager_id"), s(f, "next_followup"), s(f, "missing_details"), s(f, "details_asked"), s(f, "remarks")],
  );
  await log(id, "Details updated");
  redirect(`/enquiries/${id}`);
}

/** Edit enquiry: the details of the enquiry itself (company, contact, date, source, subject, kind of work). The rolls are edited on their own blocks. */
export async function updateEnquiryDetails(f: FormData) {
  const id = num(f, "id")!;
  const cur = await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [id]);
  if (!cur) redirect("/enquiries");
  let clientId = cur.client_id;
  const co = s(f, "company");
  if (co) {
    const hit = await one<{ id: number }>("SELECT id FROM clients WHERE NOT hidden AND (lower(name)=lower($1) OR id IN (SELECT client_id FROM client_aliases WHERE lower(alias)=lower($1))) ORDER BY in_tally DESC LIMIT 1", [co]);
    clientId = hit?.id ?? (await one<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok) VALUES ($1,'New Prospect','Domestic',true) RETURNING id", [co]))!.id;
  }
  let contactId = num(f, "contact_id");
  const cName = s(f, "contact_name"), cMail = s(f, "contact_email")?.toLowerCase(), cPhone = s(f, "contact_phone"), cDes = s(f, "contact_designation");
  if (cName || cMail) {
    const ex = cMail ? await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [clientId, cMail]) : undefined;
    contactId = ex?.id ?? (await one<{ id: number }>("INSERT INTO contacts (client_id, name, designation, email, phone, is_primary) VALUES ($1,$2,$3,$4,$5,false) RETURNING id", [clientId, cName, cDes, cMail ?? null, cPhone]))!.id;
  }
  const type = s(f, "enquiry_type") === "new_roll" ? "new_roll" : "jobwork";
  const kindRaw = s(f, "kind");
  const date = s(f, "enquiry_date");
  await run(
    `UPDATE enquiries SET client_id=$2, contact_id=COALESCE($3, contact_id), enquiry_date=COALESCE($4::date, enquiry_date), source=COALESCE($5, source), client_ref=$6, subject=COALESCE($7, subject),
       enquiry_type=$8, jobwork_types=$9 WHERE id=$1`,
    [id, clientId, contactId, date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, s(f, "source"), s(f, "client_ref"), s(f, "subject"), type, type === "jobwork" ? kindRaw : null]);
  if (contactId) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'sender') ON CONFLICT DO NOTHING", [id, contactId]);
  await log(id, "Enquiry edited");
  redirect(`/enquiries/${id}`);
}

export async function markLost(f: FormData) {
  const id = num(f, "id")!;
  await run("UPDATE enquiries SET stage='lost', status='lost', lost_reason=$2 WHERE id=$1", [id, s(f, "reason")]);
  await log(id, "Marked lost / regret", s(f, "reason") ?? "");
  redirect(`/enquiries/${id}`);
}

export async function deleteEnquiry(f: FormData) {
  const id = num(f, "id")!;
  if (s(f, "confirm")?.toUpperCase() !== "DELETE") redirect(`/enquiries/${id}`);
  await run("DELETE FROM enquiries WHERE id=$1", [id]);
  // clean up prospects created from the enquiry form that no longer have any enquiry
  await run("DELETE FROM clients c WHERE c.customer_type='New Prospect' AND NOT EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id)");
  redirect("/enquiries");
}

export async function reopen(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ n: number }>("SELECT count(*)::int AS n FROM quotes WHERE enquiry_id=$1", [id]);
  await run("UPDATE enquiries SET status='open', lost_reason=NULL, stage=$2 WHERE id=$1", [id, (q?.n ?? 0) > 0 ? "quoted" : "enquiry"]);
  await log(id, "Re-opened");
  redirect(`/enquiries/${id}`);
}

export async function addPO(f: FormData) {
  const id = num(f, "enquiry_id")!;
  const yy = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const soTag = `SO/${String(yy).slice(2)}-${String(yy + 1).slice(2)}/`;
  const mx = (await query<{ n: number | null }>("SELECT max((regexp_replace(so_no, '^.*/', ''))::int) AS n FROM purchase_orders WHERE so_no LIKE $1 AND regexp_replace(so_no, '^.*/', '') ~ '^[0-9]+$'", [`${soTag}%`]))[0]?.n ?? 0;
  await run(
    "INSERT INTO purchase_orders (enquiry_id, quote_id, po_no, po_date, order_type, value, rgp_dc_no, pdf_url, so_no, received_via, notes, delivery_terms, payment_terms) VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
    [id, num(f, "quote_id"), s(f, "po_no"), s(f, "po_date"), s(f, "order_type"), num(f, "value"), s(f, "rgp_dc_no"), s(f, "pdf_url"), `${soTag}${String(mx + 1).padStart(3, "0")}`, s(f, "received_via") || "email", s(f, "notes"), s(f, "delivery_terms"), s(f, "payment_terms")],
  );
  await run("UPDATE enquiries SET stage='po', status='won' WHERE id=$1", [id]);
  await log(id, "PO received", s(f, "po_no") ?? "");
  redirect(`/enquiries/${id}`);
}

/** Says which quotation a purchase order is for. The order then belongs to that quotation's enquiry (it is moved there if it was filed on another one). */
export async function linkPO(f: FormData) {
  const poId = num(f, "po_id")!;
  const quoteId = num(f, "quote_id");
  const po = await one<{ enquiry_id: number; po_no: string | null }>("SELECT enquiry_id, po_no FROM purchase_orders WHERE id=$1", [poId]);
  if (!po) redirect("/");
  if (!quoteId) {
    await run("UPDATE purchase_orders SET quote_id=NULL WHERE id=$1", [poId]);
    redirect(`/enquiries/${po.enquiry_id}`);
  }
  const q = await one<{ enquiry_id: number; quote_no: string }>("SELECT enquiry_id, quote_no FROM quotes WHERE id=$1", [quoteId]);
  if (!q) redirect(`/enquiries/${po.enquiry_id}`);
  await run("UPDATE purchase_orders SET quote_id=$2, enquiry_id=$3 WHERE id=$1", [poId, quoteId, q.enquiry_id]);
  await run("UPDATE enquiries SET status='won', stage=CASE WHEN stage IN ('enquiry','quoted','revised') THEN 'po' ELSE stage END WHERE id=$1", [q.enquiry_id]);
  await log(q.enquiry_id, "PO linked to quotation", `${po.po_no ?? "PO"} -> ${q.quote_no}${po.enquiry_id !== q.enquiry_id ? " (moved here from another enquiry)" : ""}`);
  if (po.enquiry_id !== q.enquiry_id) await log(po.enquiry_id, "PO moved to the enquiry of its quotation", `${po.po_no ?? "PO"} -> ${q.quote_no}`);
  redirect(`/enquiries/${q.enquiry_id}`);
}

export async function addPI(f: FormData) {
  const id = num(f, "enquiry_id")!;
  await run(
    "INSERT INTO proforma_invoices (enquiry_id,pi_no,pi_date,amount,advance_received,pdf_url) VALUES ($1,$2,$3::date,$4,$5,$6)",
    [id, s(f, "pi_no"), s(f, "pi_date"), num(f, "amount"), num(f, "advance_received"), s(f, "pdf_url")],
  );
  await run("UPDATE enquiries SET stage='pi' WHERE id=$1 AND stage IN ('enquiry','quoted','revised','po')", [id]);
  await log(id, "PI added", s(f, "pi_no") ?? "");
  redirect(`/enquiries/${id}`);
}

export async function addInvoice(f: FormData) {
  const id = num(f, "enquiry_id")!;
  await run(
    "INSERT INTO invoices (enquiry_id,invoice_no,invoice_date,amount,pdf_url) VALUES ($1,$2,$3::date,$4,$5)",
    [id, s(f, "invoice_no"), s(f, "invoice_date"), num(f, "amount"), s(f, "pdf_url")],
  );
  await run("UPDATE enquiries SET stage='invoiced' WHERE id=$1 AND stage<>'paid'", [id]);
  await log(id, "Tax invoice added", s(f, "invoice_no") ?? "");
  redirect(`/enquiries/${id}`);
}

export async function addPayment(f: FormData) {
  const id = num(f, "enquiry_id")!;
  await run(
    "INSERT INTO payments (enquiry_id,paid_on,amount,mode,reference) VALUES ($1,$2::date,$3,$4,$5)",
    [id, s(f, "paid_on"), num(f, "amount"), s(f, "mode"), s(f, "reference")],
  );
  const t = await one<{ inv: number; paid: number }>(
    `SELECT COALESCE((SELECT sum(amount) FROM invoices WHERE enquiry_id=$1),0)::float8 AS inv,
            COALESCE((SELECT sum(amount) FROM payments WHERE enquiry_id=$1),0)::float8 AS paid`,
    [id],
  );
  if (t && t.inv > 0 && t.paid >= t.inv - 1) await run("UPDATE enquiries SET stage='paid' WHERE id=$1", [id]);
  await log(id, "Payment recorded", String(num(f, "amount") ?? ""));
  redirect(`/enquiries/${id}`);
}

export async function addDocument(f: FormData) {
  const id = num(f, "enquiry_id")!;
  const e = await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [id]);
  await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,$3,$4,$5)", [
    id, e?.client_id, s(f, "kind") ?? "other", s(f, "name"), s(f, "url"),
  ]);
  await log(id, "Document linked", s(f, "name") ?? "");
  redirect(`/enquiries/${id}`);
}

export interface QuoteLineInput {
  description: string;
  qty: number;
  unit_price: number;
  roll_id?: number | null;
  costing?: unknown;
  option?: string;     // "A" / "B" / "C": this line is one of the options offered (two prices for the same roller)
}

/** A quotation is "from the costing sheet" when that enquiry's costing has a price to take; without one it was made direct. */
async function recordMadeFrom(quoteId: number, enquiryId: number) {
  await run(`UPDATE quotes SET made_from = CASE WHEN EXISTS (SELECT 1 FROM enquiry_costings k WHERE k.enquiry_id=$2
      AND COALESCE(NULLIF(k.inputs->>'quotedPrice','')::float8, NULLIF(k.inputs->>'finalPrice','')::float8, k.total::float8) > 0) THEN 'costing' ELSE 'direct' END WHERE id=$1`, [quoteId, enquiryId]);
}

/** Create a new quote (revision 0) or a revision of an existing quote number. */
export async function saveQuote(f: FormData) {
  const enquiryId = num(f, "enquiry_id")!;
  const reviseOf = num(f, "revise_of");
  const lines = JSON.parse(String(f.get("lines") ?? "[]")) as QuoteLineInput[];
  if (!lines.length) throw new Error("Add at least one line");
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);

  // ---- an unsent quotation opened with Edit: change that same row (same number, same revision), never a second quotation
  let editId = num(f, "edit_id");
  // pressing Save again on a form that has not moved on (the number is still the one this enquiry's own unsent draft already has) updates that draft; it is never "number already used" against itself
  if (!editId && !reviseOf) {
    const seq = (s(f, "quote_seq") ?? "").replace(/\D/g, "");
    if (seq) {
      const no = fmtQuoteNoQ(s(f, "prefix") ?? `ARLLP/GEN/${financialYear()}/M`, parseInt(seq, 10));
      const own = await one<{ id: number }>("SELECT id FROM quotes WHERE quote_no=$1 AND enquiry_id=$2 AND status='draft' AND NOT is_test ORDER BY id LIMIT 1", [no, enquiryId]);
      if (own) editId = own.id;
    }
  }
  if (editId) {
    const cur = await one<{ status: string; sent_at: string | null; quote_no: string }>("SELECT status, sent_at::text AS sent_at, quote_no FROM quotes WHERE id=$1 AND enquiry_id=$2", [editId, enquiryId]);
    if (!cur) redirect(`/enquiries/${enquiryId}?err=${encodeURIComponent("That quotation was not found.")}`);
    if (cur.sent_at || cur.status === "sent") redirect(`/quotes/${editId}?err=${encodeURIComponent("This quotation was already sent. Use Revise to make a corrected version.")}`);
    await run(
      `UPDATE quotes SET quote_date=COALESCE($2::date, quote_date), unit_id=$3, attn=$4, salutation=$5, subtotal=$6, gst_pct=$7, validity=$8, delivery=$9, rate_terms=$10, payment_terms=$11, extra_terms=$12,
         bill_to_name=$13, bill_to_place=$14, mfg=$15, internal_notes=$16, sales_name=$17, sales_phone=$18, gst_terms=$19, editor=$20::jsonb,
         revision_reason=CASE WHEN $21::boolean THEN $22::text ELSE revision_reason END,
         status=CASE WHEN status IN ('pending_approval','approved','with_manager') THEN 'draft' ELSE status END,
         md_shared_at=NULL, mgr_shared_at=NULL, handed_at=NULL, approved_at=NULL
       WHERE id=$1`,
      [editId, s(f, "quote_date"), num(f, "unit_id"), s(f, "attn"), s(f, "salutation"), subtotal, num(f, "gst_pct") ?? 18, s(f, "validity"), s(f, "delivery"), s(f, "rate_terms"), s(f, "payment_terms"), s(f, "extra_terms"),
       s(f, "bill_to_name"), s(f, "bill_to_place"), s(f, "mfg"), s(f, "internal_notes"), s(f, "sales_name"), s(f, "sales_phone"), s(f, "gst_terms"), s(f, "editor"), f.has("revision_reason"), s(f, "revision_reason")]);
    await run("DELETE FROM quote_lines WHERE quote_id=$1", [editId]);
    let k = 1;
    for (const l of lines) await run("INSERT INTO quote_lines (quote_id,line_no,roll_id,description,qty,unit_price,costing) VALUES ($1,$2,$3,$4,$5,$6,$7)", [editId, k++, l.roll_id ?? null, l.description, l.qty, l.unit_price, l.costing ? JSON.stringify(l.costing) : null]);
    await saveQuoteExtras(editId, f, lines);
    await rememberName(enquiryId, s(f, "bill_to_name")).catch(() => undefined);
    await log(enquiryId, cur.status === "draft" ? "Quote edited" : "Quote edited (back to draft: needs approval again)", cur.quote_no);
    redirect(s(f, "then") === "pdf" ? `/enquiries/${enquiryId}/quote?edit=${editId}&saved=1` : `/quotes/${editId}`);
  }

  let quoteNo: string;
  let revision = 0;
  if (reviseOf) {
    // the series and number of the first quotation on this enquiry never change; only the revision count goes up
    const first = await one<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision, id LIMIT 1", [enquiryId]);
    const base = first ?? await one<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE id=$1", [reviseOf]);
    quoteNo = base!.quote_no;
    const r = await one<{ r: number }>("SELECT max(revision)::int AS r FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND revision < 90", [enquiryId]);
    revision = (r?.r ?? 0) + 1;
    await run("UPDATE quotes SET status='superseded' WHERE enquiry_id=$1 AND NOT is_test AND status NOT IN ('rejected','superseded')", [enquiryId]);
  } else {
    const prefix = s(f, "prefix") ?? `ARLLP/GEN/${financialYear()}/M`;
    const typed = (s(f, "quote_seq") ?? "").replace(/\D/g, "");
    quoteNo = fmtQuoteNoQ(prefix, typed ? parseInt(typed, 10) : await nextQuoteNumber(new Date(), prefix));
    // the number is taken: say WHICH quotation has it (company, state, date) and link to it. Drafts left behind by deleted enquiries do not count: they are removed first.
    await purgeDraftsOfDeleted();
    const taken = typed ? await one<{ id: number; company: string; status: string; d: string | null; same: boolean }>(
      "SELECT q.id, c.name AS company, q.status, q.quote_date::text AS d, (q.enquiry_id=$2) AS same FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE lower(regexp_replace(q.quote_no, '-q$', '', 'i'))=lower($1) ORDER BY q.id LIMIT 1", [noBase(quoteNo), enquiryId]) : undefined;
    // the number is the PI number of another job
    const piUse = typed ? await one<{ company: string }>("SELECT c.name AS company FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id WHERE lower(p.pi_no) LIKE lower($1) || '-pi%' AND p.enquiry_id<>$2 LIMIT 1", [noBase(quoteNo), enquiryId]) : undefined;
    if (piUse) redirect(`/enquiries/${enquiryId}/quote?err=${encodeURIComponent(`${noBase(quoteNo).split("/").pop()} is already the number of the PI of ${piUse.company}. One number belongs to one transaction: pick a different number.`)}`);
    if (taken) {
      const what = `${taken.same ? "this company's own earlier " : ""}${taken.status === "draft" ? "draft " : ""}quotation to ${taken.company}${taken.d ? ` dated ${taken.d.slice(0, 10)}` : ""}`;
      redirect(`/enquiries/${enquiryId}/quote?err=${encodeURIComponent(`${quoteNo} is already used by ${what}. Open it, or pick a different number.`)}&errq=${taken.id}`);
    }
  }
  const q = await one<{ id: number }>(
    `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, unit_id, attn, salutation, status, subtotal, gst_pct,
                         validity, delivery, rate_terms, payment_terms, extra_terms, revision_reason, created_by, bill_to_name, bill_to_place, mfg, internal_notes, sales_name, sales_phone, gst_terms, is_test, editor)
     VALUES ($1,$2,$3,COALESCE($4::date,current_date),$5,$6,$7,'draft',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25::jsonb) RETURNING id`,
    [quoteNo, enquiryId, revision, s(f, "quote_date"), num(f, "unit_id"), s(f, "attn"), s(f, "salutation"), subtotal, num(f, "gst_pct") ?? 18,
     s(f, "validity"), s(f, "delivery"), s(f, "rate_terms"), s(f, "payment_terms"), s(f, "extra_terms"), s(f, "revision_reason"), await uid(), s(f, "bill_to_name"), s(f, "bill_to_place"),
     s(f, "mfg"), s(f, "internal_notes"), s(f, "sales_name"), s(f, "sales_phone"), s(f, "gst_terms"), false, s(f, "editor")],
  );
  let i = 1;
  for (const l of lines) {
    await run("INSERT INTO quote_lines (quote_id,line_no,roll_id,description,qty,unit_price,costing) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
      q!.id, i++, l.roll_id ?? null, l.description, l.qty, l.unit_price, l.costing ? JSON.stringify(l.costing) : null,
    ]);
  }
  await saveQuoteExtras(q!.id, f, lines);
  await recordMadeFrom(q!.id, enquiryId);
  await rememberName(enquiryId, s(f, "bill_to_name")).catch(() => undefined);
  await log(enquiryId, revision ? "Quote revised" : "Quote created", `${quoteNo}${revision ? " rev " + revision : ""}`);
  redirect(s(f, "then") === "pdf" ? `/enquiries/${enquiryId}/quote?edit=${q!.id}&saved=1` : `/quotes/${q!.id}`);
}

/** An unsent quotation was made for the wrong company: move it to another enquiry (its number takes that company's code, the sequence stays). */
export async function moveQuote(quoteId: number, toEnquiryId: number): Promise<{ error?: string; to?: number }> {
  const q = await one<{ enquiry_id: number; status: string; sent_at: string | null; quote_no: string; revision: number; editor: Record<string, unknown> | null }>("SELECT enquiry_id, status, sent_at::text AS sent_at, quote_no, revision, editor FROM quotes WHERE id=$1", [quoteId]);
  if (!q) return { error: "Quotation not found" };
  if (q.sent_at || q.status === "sent") return { error: "This quotation was already sent, so it cannot be moved. Make a new one for the other company." };
  if (q.enquiry_id === toEnquiryId) return { error: "It is already on that enquiry." };
  const e = await one<{ client_id: number; name: string; client_code: string | null; enquiry_no: string }>("SELECT e.client_id, c.name, c.client_code, e.enquiry_no FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [toEnquiryId]);
  if (!e) return { error: "That enquiry was not found." };
  let no = q.quote_no;
  if (!/^TEST\//.test(no)) {
    const seq = no.match(/(\d+)(?:-Q)?$/)?.[1];
    const { suggestQuotePrefix, fmtQuoteNoQ: fmtQuoteNo, nextQuoteNumber } = await import("./quoteNo");
    const prefix = await suggestQuotePrefix(e.name, e.client_code, new Date(), e.client_id);
    no = fmtQuoteNo(prefix, seq ? parseInt(seq, 10) : await nextQuoteNumber(new Date(), prefix));
    const clash = await one<{ id: number }>("SELECT id FROM quotes WHERE quote_no=$1 AND revision=$2 AND id<>$3", [no, q.revision, quoteId]);
    if (clash) no = fmtQuoteNo(prefix, await nextQuoteNumber(new Date(), prefix));
  }
  const { billNames } = await import("./names");
  const bill = (await billNames(e.client_id))[0] ?? e.name;
  const ed = q.editor ? { ...q.editor, billName: bill, addrPlace: "", attn: "", unitId: null } : null;
  await run("UPDATE quotes SET enquiry_id=$2, quote_no=$3, bill_to_name=$4, bill_to_place=NULL, attn=NULL, unit_id=NULL, editor=$5::jsonb WHERE id=$1", [quoteId, toEnquiryId, no, bill, ed ? JSON.stringify(ed) : null]);
  await run("UPDATE quote_lines SET roll_id=NULL WHERE quote_id=$1", [quoteId]);
  await run("UPDATE enquiries SET stage='enquiry' WHERE id=$1 AND stage IN ('quoted','revised') AND NOT EXISTS (SELECT 1 FROM quotes WHERE enquiry_id=$1)", [q.enquiry_id]);
  await log(q.enquiry_id, "Quote moved to another company", `${q.quote_no} → ${e.name} (${e.enquiry_no})`);
  await log(toEnquiryId, "Quote moved here from another company", no);
  return { to: toEnquiryId };
}


/** Deletes a revision that was never sent to the client, and puts the version before it back as the live one. */
export async function deleteUnsentRevision(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; quote_no: string; revision: number; sent_at: string | null; status: string }>("SELECT enquiry_id, quote_no, revision, sent_at::text, status FROM quotes WHERE id=$1", [id]);
  if (!q || q.revision < 1 || q.sent_at || q.status === "sent") redirect(`/quotes/${id}`);
  const prev = await one<{ id: number; sent_at: string | null }>("SELECT id, sent_at::text FROM quotes WHERE enquiry_id=$1 AND quote_no=$2 AND id<>$3 AND revision<$4 ORDER BY revision DESC, id DESC LIMIT 1", [q!.enquiry_id, q!.quote_no, id, q!.revision]);
  await run("DELETE FROM quote_lines WHERE quote_id=$1", [id]);
  await run("DELETE FROM quotes WHERE id=$1", [id]);
  if (prev) await run("UPDATE quotes SET status=CASE WHEN sent_at IS NOT NULL THEN 'sent' WHEN handed_at IS NOT NULL THEN 'with_manager' ELSE 'draft' END WHERE id=$1 AND status='superseded'", [prev.id]);
  await log(q!.enquiry_id, `Revision ${q!.revision} deleted (never sent)`, q!.quote_no);
  redirect(prev ? `/quotes/${prev.id}` : `/enquiries/${q!.enquiry_id}`);
}

/** Sales manager hands a draft (or sent-back) quote to the approver. */
export async function submitForApproval(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; quote_no: string }>("SELECT enquiry_id, quote_no FROM quotes WHERE id=$1", [id]);
  await run("UPDATE quotes SET status='pending_approval', submitted_at=now(), approval_note=NULL WHERE id=$1 AND status IN ('draft','changes_requested')", [id]);
  await log(q!.enquiry_id, "Quote submitted for approval", q!.quote_no);
  redirect(`/quotes/${id}`);
}

/** Approver reviews inputs + formulas, may edit values, then approves / sends back / rejects. */
export async function reviewQuote(f: FormData) {
  const id = num(f, "id")!;
  const decision = s(f, "decision") ?? "send_back";
  const me = await one<{ id: number; name: string; role: string }>("SELECT id, name, role FROM app_users WHERE id=$1", [await uid()]);
  if (!me || me.role !== "admin") throw new Error("Only an approver (admin) can review quotations. Switch user in the sidebar.");

  const old = await one<{ enquiry_id: number; quote_no: string; subtotal: number }>("SELECT enquiry_id, quote_no, subtotal::float8 AS subtotal FROM quotes WHERE id=$1", [id]);
  const lines = JSON.parse(String(f.get("lines") ?? "[]")) as QuoteLineInput[];
  if (!lines.length) throw new Error("A quotation needs at least one line");
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
  const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "changes_requested";

  await run(
    `UPDATE quotes SET subtotal=$2, gst_pct=$3, attn=$4, salutation=$5, validity=$6, delivery=$7, rate_terms=$8, payment_terms=$9, extra_terms=$10,
            unit_id=COALESCE($11, unit_id), status=$12, approved_by=$13, approved_at=now(), approval_note=$14 WHERE id=$1`,
    [id, subtotal, num(f, "gst_pct") ?? 18, s(f, "attn"), s(f, "salutation"), s(f, "validity"), s(f, "delivery"), s(f, "rate_terms"),
     s(f, "payment_terms"), s(f, "extra_terms"), num(f, "unit_id"), status, me.id, s(f, "note")],
  );
  await run("DELETE FROM quote_lines WHERE quote_id=$1", [id]);
  let i = 1;
  for (const l of lines) {
    await run("INSERT INTO quote_lines (quote_id,line_no,roll_id,description,qty,unit_price,costing) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
      id, i++, l.roll_id ?? null, l.description, l.qty, l.unit_price, l.costing ? JSON.stringify(l.costing) : null,
    ]);
  }
  const changed = Math.round(old!.subtotal) !== Math.round(subtotal);
  await log(
    old!.enquiry_id,
    decision === "approve" ? "Quote approved" : decision === "reject" ? "Quote rejected" : "Quote sent back with changes",
    `${old!.quote_no} · by ${me.name}${changed ? ` · value edited ${Math.round(old!.subtotal)} → ${Math.round(subtotal)}` : ""}${s(f, "note") ? " · " + s(f, "note") : ""}`,
  );
  redirect(decision === "approve" ? `/quotes/${id}` : "/approvals");
}

/** The MD: the admin the quotations go to for approval. */
async function mdUser() {
  return one<{ id: number; name: string }>("SELECT id, name FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
}

/** The quotation was sent on WhatsApp to the MD and/or the sales manager (the message itself is sent by hand from the person's own WhatsApp). */
export async function shareQuote(quoteId: number, targets: string[]) {
  const q = await one<{ enquiry_id: number; quote_no: string; status: string }>("SELECT enquiry_id, quote_no, status FROM quotes WHERE id=$1", [quoteId]);
  if (!q) return;
  if (targets.includes("md")) {
    await run("UPDATE quotes SET md_shared_at=now(), status=CASE WHEN status IN ('draft','changes_requested') THEN 'pending_approval' ELSE status END, submitted_at=COALESCE(submitted_at, now()) WHERE id=$1", [quoteId]);
    await log(q.enquiry_id, "Quotation sent to MD on WhatsApp for approval", q.quote_no);
  }
  if (targets.includes("mgr")) {
    await run("UPDATE quotes SET mgr_shared_at=now(), handed_at=COALESCE(handed_at, now()) WHERE id=$1", [quoteId]);
    await log(q.enquiry_id, "Quotation sent to the sales manager on WhatsApp", q.quote_no);
  }
}

/** The MD said OK (on WhatsApp, in person, on the phone): recorded as his approval. */
export async function approveByMd(f: FormData) {
  const who = (await actingUser()).me;
  if (!who || !isApprover(who.role)) throw new Error("Only the MD or the admin can approve.");
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; quote_no: string; status: string }>("SELECT enquiry_id, quote_no, status FROM quotes WHERE id=$1", [id]);
  if (!q) throw new Error("Quote not found");
  const md = await mdUser();
  const via = s(f, "via") ?? "whatsapp";
  const label = via === "whatsapp" ? "on WhatsApp" : via === "phone" ? "on the phone" : "in person";
  await run("UPDATE quotes SET status='approved', approved_by=$2, approved_at=now(), md_ok_via=$3, approval_note=$4 WHERE id=$1 AND status IN ('draft','pending_approval','changes_requested')",
    [id, md?.id ?? null, via, s(f, "note") ?? `Approved ${label}`]);
  await log(q.enquiry_id, `Quotation approved by ${md?.name ?? "MD"} (${label})`, q.quote_no);
  redirect(s(f, "back") ?? `/quotes/${id}`);
}

/** Save a person's WhatsApp number so the share buttons can open their chat. */
export async function savePhone(f: FormData) {
  const uid = num(f, "user_id"); const back = s(f, "back") ?? "/";
  const phone = (s(f, "phone") ?? "").replace(/[^\d+]/g, "");
  if (uid && phone.length >= 10) await run("UPDATE app_users SET phone=$2 WHERE id=$1", [uid, phone]);
  redirect(back);
}

/** Sends the approved quote PDF from marketing@ through the Gmail API. */
/** The approved quotation was given to the sales manager (usually on WhatsApp) to pass on to the client. */
export async function handToManager(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; quote_no: string; status: string }>("SELECT enquiry_id, quote_no, status FROM quotes WHERE id=$1", [id]);
  if (!q) throw new Error("Quote not found");
  const mgr = num(f, "manager_id")
    ?? (await one<{ sales_manager_id: number | null }>("SELECT sales_manager_id FROM enquiries WHERE id=$1", [q.enquiry_id]))?.sales_manager_id ?? null;
  const via = s(f, "via") ?? "whatsapp";
  await run(
    "UPDATE quotes SET status='with_manager', handed_at=now(), handed_to=$2, handed_via=$3 WHERE id=$1 AND status IN ('approved','with_manager')",
    [id, mgr, via]);
  if (mgr) await run("UPDATE enquiries SET sales_manager_id=$2 WHERE id=$1 AND sales_manager_id IS NULL", [q.enquiry_id, mgr]);
  const nm = mgr ? (await one<{ name: string }>("SELECT name FROM app_users WHERE id=$1", [mgr]))?.name : null;
  await log(q.enquiry_id, `Quotation given to ${nm ?? "sales manager"} (${via})`, q.quote_no);
  redirect(`/quotes/${id}`);
}

/** The sales manager confirmed he sent the quotation to the client himself (WhatsApp, mail from his own id, in person). */
export async function managerSentToClient(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; revision: number; quote_no: string }>("SELECT enquiry_id, revision, quote_no FROM quotes WHERE id=$1", [id]);
  if (!q) throw new Error("Quote not found");
  const via = s(f, "via") ?? "manager_whatsapp";
  // the manager told the client, but our official mail has not gone: it stays "with manager" until the marketing@ mail is sent
  await run("UPDATE quotes SET status='with_manager', handed_at=COALESCE(handed_at, now()), sent_via=$2 WHERE id=$1", [id, via]);
  await run("UPDATE enquiries SET stage=$2 WHERE id=$1 AND stage IN ('enquiry','quoted','revised')", [q.enquiry_id, q.revision > 0 ? "revised" : "quoted"]);
  await log(q.enquiry_id, `Quotation told to client by sales manager (${via.replace("manager_", "")}); official mail still to go`, q.quote_no);
  redirect(`/quotes/${id}`);
}

export async function sendQuote(f: FormData) {
  const id = num(f, "id")!;
  const back = s(f, "back") ?? `/quotes/${id}`;
  const bad = (m: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(m)}`);
  const q = await one<{ enquiry_id: number; status: string; quote_no: string; revision: number }>(
    "SELECT enquiry_id, status, quote_no, revision FROM quotes WHERE id=$1", [id]);
  if (!q) throw new Error("Quote not found");
  if (!["approved", "with_manager", "sent"].includes(q.status)) bad("Only an approved quotation can be sent.");
  // recipients: the people picked on the form (To / Cc per contact) plus anything typed in the boxes
  const toList: string[] = [], ccList: string[] = [];
  const picked: { id: number; as: string }[] = [];
  for (const [k, v] of f.entries()) if (/^r_\d+$/.test(k) && (v === "to" || v === "cc")) picked.push({ id: parseInt(k.slice(2), 10), as: v });
  if (picked.length) {
    const rows = await query<{ id: number; email: string }>("SELECT id, email FROM contacts WHERE id = ANY($1::int[]) AND email IS NOT NULL", [picked.map((p) => p.id)]);
    for (const p of picked) { const em = rows.find((r) => r.id === p.id)?.email?.trim(); if (em) (p.as === "to" ? toList : ccList).push(em); }
  }
  const split = (v: string | null) => (v ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  toList.push(...split(s(f, "to")));
  ccList.push(...split(s(f, "cc")));
  const uniq = (a: string[]) => a.filter((x, i) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  const toU = uniq(toList), ccU = uniq(ccList).filter((x) => !toU.some((t) => t.toLowerCase() === x.toLowerCase()));
  const to = toU.join(", ");
  if (!to) bad("Pick at least one person to send it to.");
  const { sendMail } = await import("./gmail");
  const { quotePdf } = await import("./quotePdf");
  const mailKit = await import("./quoteMail");
  try {
    const pdf = await quotePdf(id);
    const tv = s(f, "trail"); const trail = tv && tv !== "none" ? await (await import("./mailTrail")).trailFor(q.enquiry_id, tv === "1" ? "default" : tv) : null;
    const res = await sendMail({
      ...(trail ? { threadId: trail.threadId, inReplyTo: trail.messageId } : {}),
      to, cc: ccU.length ? ccU.join(", ") : undefined, subject: s(f, "subject") ?? `Quotation ${q.quote_no}`,
      text: `${s(f, "body") ?? ""}\n\n${mailKit.SIGNATURE_TEXT}`, html: mailKit.mailHtml(s(f, "body") ?? ""), inline: mailKit.logoInline(),
      attachments: pdf ? [{ filename: pdf.filename, mime: "application/pdf", content: pdf.buffer }] : [],
    });
    // a mail only to our own addresses is a test: it goes out, but the quotation is not marked as sent to the client
    const testOnly = [...toU, ...ccU].every((e) => /@ashokarolls\.com$/i.test(e));
    const resend = s(f, "resend") === "1"; // the same quotation mailed again: nothing about it changes, only the mail goes out
    if (!testOnly) {
      if (!resend) await run(
        "UPDATE quotes SET status='sent', sent_at=COALESCE(sent_at, now()), emailed_at=now(), sent_via=COALESCE(sent_via,'email'), sent_to=$2, sent_message_id=$3, email_link=$4 WHERE id=$1",
        [id, to, res.id, `https://mail.google.com/mail/?authuser=marketing@ashokarolls.com#all/${res.id}`]);
      if (!resend) await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised') THEN $2 ELSE stage END, with_mgr=false WHERE id=$1", [q.enquiry_id, q.revision > 0 ? "revised" : "quoted"]);
      // an address typed into the To / Cc boxes that the company does not have yet is kept as a contact, and put on this enquiry
      const typed = [...split(s(f, "to")).map((a) => ({ a, role: "to" })), ...split(s(f, "cc")).map((a) => ({ a, role: "cc" }))].filter((x) => !/@(ashokarolls\.com|ashokaroll1|amdllp)/i.test(x.a));
      if (typed.length) {
        const cid = (await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [q.enquiry_id]))?.client_id;
        for (const t of typed) {
          if (!cid) break;
          const have = await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=lower($2) LIMIT 1", [cid, t.a]);
          const contactId = have?.id ?? (await one<{ id: number }>("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,$2,$3,false) RETURNING id", [cid, t.a.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), t.a]))?.id;
          if (contactId) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [q.enquiry_id, contactId, t.role]).catch(() => undefined);
        }
      }
      await log(q.enquiry_id, resend ? "Quote emailed again from marketing@" : "Quote emailed from marketing@", `${q.quote_no} → ${to}${ccU.length ? " (cc " + ccU.join(", ") + ")" : ""}`);
    }
  } catch (e) {
    bad((e as Error).message);
  }
  // sent from the editor page: that page no longer opens for a sent quotation, so land on the quotation itself
  redirect(/\/quote\?/.test(back) ? `/quotes/${id}` : back);
}

export async function markQuoteSent(f: FormData) {
  const id = num(f, "id")!;
  const q = await one<{ enquiry_id: number; revision: number; quote_no: string }>(
    "SELECT enquiry_id, revision, quote_no FROM quotes WHERE id=$1",
    [id],
  );
  await run("UPDATE quotes SET status='sent', sent_at=COALESCE(sent_at, now()), sent_via=COALESCE(sent_via,'manual'), pdf_url=COALESCE($2,pdf_url), email_link=COALESCE($3,email_link) WHERE id=$1", [
    id, s(f, "pdf_url"), s(f, "email_link"),
  ]);
  await run("UPDATE enquiries SET stage=$2 WHERE id=$1 AND stage IN ('enquiry','quoted','revised')", [
    q!.enquiry_id, q!.revision > 0 ? "revised" : "quoted",
  ]);
  await log(q!.enquiry_id, "Quote sent", q!.quote_no);
  redirect(`/quotes/${id}`);
}

/** Notes on the enquiry page: one box (the old missing-details, asked-from-client and remarks all live in it) and the next follow-up date. */
export async function saveNotes(f: FormData) {
  const id = num(f, "id")!;
  await run("UPDATE enquiries SET remarks=$2, missing_details=NULL, details_asked=NULL, next_followup=$3::date WHERE id=$1", [id, s(f, "notes"), s(f, "next_followup")]);
  await log(id, "Notes updated");
  redirect(`/enquiries/${id}`);
}

/** The red next-step button: the latest quotation of this enquiry has been sent to the client. */
export async function markLatestQuoteSent(f: FormData) {
  const eid = num(f, "enquiry_id")!;
  const q = await one<{ id: number; revision: number; quote_no: string }>("SELECT id, revision, quote_no FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC LIMIT 1", [eid]);
  if (!q) redirect(`/enquiries/${eid}`);
  await run("UPDATE quotes SET status='sent', sent_at=COALESCE(sent_at, now()), sent_via=COALESCE(sent_via,'manual') WHERE id=$1", [q!.id]);
  await run("UPDATE enquiries SET stage=$2 WHERE id=$1 AND stage IN ('enquiry','quoted','revised')", [eid, q!.revision > 0 ? "revised" : "quoted"]);
  await log(eid, "Quote marked as sent", q!.quote_no);
  redirect(`/enquiries/${eid}`);
}

export async function saveSettings(f: FormData) {
  for (const [k, v] of f.entries()) {
    if (typeof v === "string" && k.startsWith("s_")) {
      await run("INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [k.slice(2), v]);
    }
  }
  redirect("/settings");
}

export async function addUser(f: FormData) {
  await run("INSERT INTO app_users (name,email,role,phone) VALUES ($1,$2,$3,$4)", [s(f, "name"), s(f, "email"), s(f, "role") ?? "sales", s(f, "phone")]);
  (await import("./cache")).clearCache();
  redirect("/settings");
}

export async function saveUser(f: FormData) {
  await run("UPDATE app_users SET name=COALESCE($2,name), email=$3, phone=$4, role=COALESCE($5,role), active=$6 WHERE id=$1", [num(f, "id"), s(f, "name"), s(f, "email"), s(f, "phone"), s(f, "role"), f.get("active") === "on"]);
  (await import("./cache")).clearCache();
  redirect("/settings");
}

/** Remove a team member: deleted when nothing points at them, otherwise just switched off (so old enquiries and quotations keep their manager's name). */
export async function removeUser(f: FormData) {
  const id = num(f, "id");
  const used = await one<{ n: number }>("SELECT ((SELECT count(*) FROM enquiries WHERE sales_manager_id=$1) + (SELECT count(*) FROM quotes WHERE approved_by=$1 OR handed_to=$1))::int AS n", [id]);
  if (used && used.n > 0) await run("UPDATE app_users SET active=false WHERE id=$1", [id]);
  else await run("DELETE FROM app_users WHERE id=$1", [id]);
  (await import("./cache")).clearCache();
  redirect("/settings");
}

export async function updateRate(f: FormData) {
  await run("UPDATE rate_card SET min_rate=$2, std_rate=$3, coating=$4, thickness=$5, hardness=$6 WHERE id=$1", [
    num(f, "id"), s(f, "min_rate"), s(f, "std_rate"), s(f, "coating"), s(f, "thickness"), s(f, "hardness"),
  ]);
  redirect("/rates");
}


/** The unguessable link that opens this quotation's PDF: what goes in the WhatsApp message. */
export async function shareToken(quoteId: number): Promise<string | null> {
  const q = await one<{ share_token: string | null }>("SELECT share_token FROM quotes WHERE id=$1", [quoteId]);
  if (!q) return null;
  if (q.share_token) return q.share_token;
  const t = (await import("node:crypto")).randomBytes(15).toString("base64url");
  await run("UPDATE quotes SET share_token=$2 WHERE id=$1", [quoteId, t]);
  return t;
}


/** It was sent outside the app (WhatsApp from a phone, a mail from someone's own mailbox, in person): record it, with the day it really happened. */
export async function markDone(quoteId: number, what: "md" | "mgr" | "client", via: string, day?: string): Promise<{ error?: string }> {
  const q = await one<{ enquiry_id: number; quote_no: string; revision: number; status: string }>("SELECT enquiry_id, quote_no, revision, status FROM quotes WHERE id=$1", [quoteId]);
  if (!q) return { error: "Quotation not found" };
  const when = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day} 12:00:00+05:30` : null;
  if (what === "md") {
    await run("UPDATE quotes SET md_shared_at=COALESCE($2::timestamptz, now()), status=CASE WHEN status IN ('draft','changes_requested') THEN 'pending_approval' ELSE status END, submitted_at=COALESCE(submitted_at, now()) WHERE id=$1", [quoteId, when]);
    await log(q.enquiry_id, "Quotation sent to the MD (outside the app, marked by hand)", q.quote_no);
  } else if (what === "mgr") {
    await run("UPDATE quotes SET mgr_shared_at=COALESCE($2::timestamptz, now()), handed_at=COALESCE(handed_at, COALESCE($2::timestamptz, now())) WHERE id=$1", [quoteId, when]);
    await log(q.enquiry_id, "Quotation sent to the sales manager (outside the app, marked by hand)", q.quote_no);
  } else {
    const v = ["manager_whatsapp", "manager_email", "manager_other", "email", "manual"].includes(via) ? via : "manual";
    await run("UPDATE quotes SET status='sent', sent_at=COALESCE($2::timestamptz, now()), sent_via=$3 WHERE id=$1", [quoteId, when, v]);
    await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised') THEN $2 ELSE stage END, with_mgr=false WHERE id=$1", [q.enquiry_id, q.revision > 0 ? "revised" : "quoted"]);
    await log(q.enquiry_id, `Quotation sent to the client (${v.replace("_", " ")}, marked by hand)`, q.quote_no);
  }
  return {};
}
