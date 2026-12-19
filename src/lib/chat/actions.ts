import fs from "node:fs";
import path from "node:path";
import { getDb, one, query, run } from "../db";
import { clearCache } from "../cache";
import { ATT_DIR, safeAttachmentPath } from "../files";
import { financialYear, fmtQuoteNoQ, nextQuoteNumber } from "../quoteNo";
import { mergeEnquiryRows, undoMergeEnquiry } from "../enquiryMerge";

/**
 * What the chat is allowed to DO in the app. The AI only ever *proposes* an action; nothing runs until the person presses "Do it".
 * Every action writes down how to undo itself, and the person can press "Undo" afterwards.
 */
type A = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const numv = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const dateOr = (v: unknown, d: string) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);
const today = () => new Date().toISOString().slice(0, 10);

export interface RollIn { type?: string; qty?: number; dia?: number; fl?: number; coating?: string; notes?: string; pipe_od?: number; shell_thk?: number; coating_thk?: string }
export interface LineIn { description: string; qty?: number; unit_price: number; roll_no?: number }

export const ACTION_DOC = `ACTIONS (you can DO things in the app, not only read it). Call propose_action with one of these; the person sees a preview card and presses "Do it" - you never run anything yourself, so never say it is done, say "I've set it up, press Do it".
- create_enquiry {client_id, enquiry_type: "new_roll"|"jobwork", enquiry_date?: "YYYY-MM-DD", source?, sales_manager_id?, subject?, message?, rolls:[{type, qty, dia, fl, coating?, coating_thk?, pipe_od?, shell_thk?, notes?}]}
- attach_quotation {enquiry_id, file_path (a file the person attached), quote_no (exactly as printed on the PDF), quote_date, lines:[{description, qty, unit_price, roll_no? (1-based roller of the enquiry)}], validity?, delivery?, rate_terms?, payment_terms?, gst_pct?, sales_name?, sales_phone?, sent: false|true, sent_to?}  - records a quotation that was made outside the app, with the user's own PDF
- make_quotation {enquiry_id, lines:[{description, qty, unit_price, roll_no?}], validity?, delivery?, payment_terms?} - a new quotation made by the app (next number in the series, PDF made by the app)
- mark_quote_sent {quote_no, sent_to?, sent_at?: ISO time} - the quotation went to the client by email
- set_enquiry {enquiry_id, status?: "open"|"won"|"lost"|"hold", lost_reason?, sales_manager_id?, source?, enquiry_date?, enquiry_type?}
- merge_enquiry {from_enquiry_id, into_enquiry_id} - the first is a duplicate of the second: everything on it moves to the second
- record_po {enquiry_id, po_no, po_date?, order_type?: "New roll"|"Job work"|"Repair", value?, received_via?: "email"|"whatsapp"|"post", file_path? (attached PO), notes?} - a purchase order came in
- record_payment {enquiry_id, amount, paid_on?, mode?, reference?}
- add_sales_manager {name, phone?, email?}
- add_contact {client_id, name, designation?, phone?, email?}
- update_client {client_id, address?, city?, state?, gst_no?}
RULES: find ids first with run_sql (clients, enquiries, quotes, app_users). NEVER guess the sales manager, lead source, enquiry date, type of work or a price: if the person has not said it, ask one short question (or leave it out when it is optional). Quotation numbers and prices from an attached PDF are read off that PDF. Use rupees as plain numbers. Do one action per card; for several things, propose them one after the other.`;

export const PROPOSE_TOOL = {
  name: "propose_action",
  description: "Propose ONE change to the app's data for the person to confirm (they see a preview and press Do it). Never executes by itself. See the ACTIONS list in the system prompt for the action names and their arguments.",
  input_schema: { type: "object", properties: { action: { type: "string" }, args: { type: "object" }, why: { type: "string", description: "One short line: what this does, in plain words" } }, required: ["action", "args"] },
};

let ready: Promise<void> | null = null;
export function ensurePending(): Promise<void> {
  return (ready ??= (async () => {
    await run("CREATE TABLE IF NOT EXISTS chat_pending (id serial PRIMARY KEY, thread_id int, action text NOT NULL, args jsonb NOT NULL, preview text NOT NULL, status text NOT NULL DEFAULT 'pending', result text, undo jsonb, created_at timestamptz DEFAULT now(), done_at timestamptz)");
  })().catch((e) => { ready = null; throw e; }));
}

async function clientName(id: number) { return (await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [id]))?.name ?? null; }
const mgrName = async (id: number | null) => (id ? (await one<{ name: string }>("SELECT name FROM app_users WHERE id=$1", [id]))?.name ?? null : null);

/** Checks the arguments and writes the preview text. Throws a plain sentence when something is missing or wrong, so the AI can ask the person. */
export async function preview(action: string, a: A): Promise<string> {
  switch (action) {
    case "create_enquiry": {
      const cid = numv(a.client_id); const cn = cid ? await clientName(cid) : null;
      if (!cn) throw new Error("client_id is not a company in the app: look it up first");
      const rolls = (Array.isArray(a.rolls) ? a.rolls : []) as RollIn[];
      if (!rolls.length) throw new Error("at least one roller is needed");
      const m = numv(a.sales_manager_id); const mn = await mgrName(m);
      return `New enquiry for ${cn}\nType: ${a.enquiry_type === "jobwork" ? "Job work" : "New roller"} · date ${dateOr(a.enquiry_date, today())} · source ${str(a.source) ?? "not set"} · sales manager ${mn ?? "not set"}\n` +
        rolls.map((r, i) => `${i + 1}. ${r.type ?? "Roller"} x ${r.qty ?? 1}${r.dia ? ` · Dia ${r.dia}` : ""}${r.fl ? ` x ${r.fl} mm` : ""}${r.coating ? ` · ${r.coating}${r.coating_thk ? " " + r.coating_thk + " mm" : ""}` : ""}`).join("\n");
    }
    case "attach_quotation": case "make_quotation": {
      const eid = numv(a.enquiry_id); const e = eid ? await one<{ id: number; ref: string | null; cname: string }>("SELECT e.id, e.ref, c.name AS cname FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [eid]) : undefined;
      if (!e) throw new Error("enquiry_id not found: look it up first");
      const lines = (Array.isArray(a.lines) ? a.lines : []) as LineIn[];
      if (!lines.length || lines.some((l) => !numv(l.unit_price))) throw new Error("every line needs a price");
      const total = lines.reduce((s, l) => s + Number(l.unit_price) * (numv(l.qty) ?? 1), 0);
      let head = `${action === "attach_quotation" ? "Record quotation " + (str(a.quote_no) ?? "?") : "Make a new quotation"} on ${e.cname}`;
      if (action === "attach_quotation") {
        if (!str(a.quote_no)) throw new Error("quote_no (as printed on the PDF) is needed");
        const p = str(a.file_path) ? safeAttachmentPath(String(a.file_path)) : null;
        if (!p || !fs.existsSync(p)) throw new Error("the PDF was not found: ask the person to attach it again");
        if (await one("SELECT 1 FROM quotes WHERE quote_no=$1 AND NOT is_test", [String(a.quote_no)])) throw new Error(`${a.quote_no} already exists in the app`);
        head += ` · ${a.sent ? "marked SENT by email" + (str(a.sent_to) ? " to " + a.sent_to : "") : "not marked sent"}`;
      }
      return `${head}\n${lines.map((l, i) => `${i + 1}. ${String(l.description).split("\n")[0].slice(0, 80)} · ${numv(l.qty) ?? 1} x Rs ${inr(Number(l.unit_price))}`).join("\n")}\nTotal Rs ${inr(total)} + GST`;
    }
    case "mark_quote_sent": {
      const q = await one<{ id: number; status: string; cname: string }>("SELECT q.id, q.status, c.name AS cname FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.quote_no=$1 AND NOT q.is_test ORDER BY q.id DESC LIMIT 1", [String(a.quote_no ?? "")]);
      if (!q) throw new Error("quotation number not found");
      return `Mark ${a.quote_no} (${q.cname}) as sent to the client by email${str(a.sent_to) ? " to " + a.sent_to : ""}. It is "${q.status}" now.`;
    }
    case "set_enquiry": {
      const e = await one<{ ref: string | null; cname: string }>("SELECT e.ref, c.name AS cname FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [numv(a.enquiry_id)]);
      if (!e) throw new Error("enquiry not found");
      const bits: string[] = [];
      if (str(a.status)) bits.push(`status → ${a.status}${a.status === "lost" ? " (" + (str(a.lost_reason) ?? "no reason given") + ")" : ""}`);
      if (numv(a.sales_manager_id)) bits.push(`sales manager → ${await mgrName(numv(a.sales_manager_id)) ?? "?"}`);
      if (str(a.source)) bits.push(`source → ${a.source}`);
      if (str(a.enquiry_date)) bits.push(`date → ${a.enquiry_date}`);
      if (str(a.enquiry_type)) bits.push(`type → ${a.enquiry_type}`);
      if (!bits.length) throw new Error("nothing to change");
      return `Change ${e.cname}: ${bits.join(" · ")}`;
    }
    case "merge_enquiry": {
      const one2 = async (id: unknown) => one<{ cname: string; subject: string | null }>("SELECT c.name AS cname, left(e.subject,60) AS subject FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [numv(id)]);
      const f = await one2(a.from_enquiry_id), t = await one2(a.into_enquiry_id);
      if (!f || !t || numv(a.from_enquiry_id) === numv(a.into_enquiry_id)) throw new Error("two different enquiries are needed: look both up first");
      return `Merge the enquiry for ${f.cname}${f.subject ? " (" + f.subject + ")" : ""} into the enquiry for ${t.cname}${t.subject ? " (" + t.subject + ")" : ""}. Its mails, quotations, POs and files move there.`;
    }
    case "record_po": {
      const e = await one<{ ref: string | null; cname: string }>("SELECT e.ref, c.name AS cname FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [numv(a.enquiry_id)]);
      if (!e) throw new Error("enquiry not found");
      if (!str(a.po_no)) throw new Error("the PO number is needed");
      return `PO ${a.po_no} received on ${e.cname}${numv(a.value) ? " · Rs " + inr(Number(a.value)) : ""} · ${str(a.po_date) ?? "date not set"} · via ${str(a.received_via) ?? "email"}. The enquiry becomes Won.`;
    }
    case "record_payment": {
      const e = await one<{ ref: string | null; cname: string }>("SELECT e.ref, c.name AS cname FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [numv(a.enquiry_id)]);
      if (!e || !numv(a.amount)) throw new Error("an enquiry and an amount are needed");
      return `Payment of Rs ${inr(Number(a.amount))} received on ${e.cname} on ${dateOr(a.paid_on, today())}${str(a.mode) ? " by " + a.mode : ""}${str(a.reference) ? " · ref " + a.reference : ""}`;
    }
    case "add_sales_manager": {
      if (!str(a.name)) throw new Error("a name is needed");
      return `Add sales manager ${a.name}${str(a.phone) ? " · " + a.phone : ""}${str(a.email) ? " · " + a.email : ""}`;
    }
    case "add_contact": {
      const cn = numv(a.client_id) ? await clientName(Number(a.client_id)) : null;
      if (!cn) throw new Error("client_id is not a company in the app");
      if (!str(a.name)) throw new Error("a name is needed");
      return `Add contact to ${cn}: ${a.name}${str(a.designation) ? " (" + a.designation + ")" : ""}${str(a.phone) ? " · " + a.phone : ""}${str(a.email) ? " · " + a.email : ""}`;
    }
    case "update_client": {
      const cn = numv(a.client_id) ? await clientName(Number(a.client_id)) : null;
      if (!cn) throw new Error("client_id is not a company in the app");
      const bits = ["address", "city", "state", "gst_no"].filter((k) => str(a[k])).map((k) => `${k} → ${a[k]}`);
      if (!bits.length) throw new Error("nothing to change");
      return `Update ${cn}: ${bits.join(" · ")}`;
    }
    default: throw new Error(`unknown action "${action}"`);
  }
}

const fyShort = () => financialYear().slice(2); // refs use 26-27, enquiry numbers and quote numbers use 2026-27

/** Runs an approved action. Returns what happened and the data needed to undo it. */
export async function execute(action: string, a: A): Promise<{ text: string; undo: A; link?: string }> {
  const db = await getDb();
  switch (action) {
    case "create_enquiry": {
      const cid = Number(a.client_id); const type = a.enquiry_type === "jobwork" ? "jobwork" : "new_roll";
      const rolls = a.rolls as RollIn[]; const mid = numv(a.sales_manager_id);
      const pre = type === "jobwork" ? "JW" : "NR", fy = fyShort(), fyLong = financialYear(new Date(dateOr(a.enquiry_date, today())));
      const id = await db.transaction(async (tx) => {
        const c = (await tx.query<{ n: number }>(`SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE '${pre}-${fy}/%'`)).rows[0].n;
        const c2 = (await tx.query<{ n: number }>(`SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/${fyLong}/%'`)).rows[0].n;
        const ref = `${pre}-${fy}/${String(c + 1).padStart(4, "0")}`, no = `AR/ENQ/${fyLong}/${String(c2 + 1).padStart(4, "0")}`;
        const title = rolls.map((r) => r.type ?? "Roller").join(" + ").slice(0, 120);
        const d = dateOr(a.enquiry_date, today());
        const e = (await tx.query<{ id: number }>(`INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, subject, client_message, sales_manager_id, stage, status)
          VALUES ($1,$2,$3,$4::date,$4::date,$5,$6,$7,$8,$9,'enquiry','open') RETURNING id`, [no, ref, cid, d, str(a.source), type, str(a.subject) ?? title, str(a.message), mid])).rows[0].id;
        let n = 0;
        for (const r of rolls) await tx.query(`INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating, coating_thickness, shell_od, shell_thk, other_spec) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [e, ++n, r.type ?? "Roller", r.qty ?? 1, numv(r.dia), numv(r.fl), str(r.coating), r.coating_thk ?? null, numv(r.pipe_od), numv(r.shell_thk), str(r.notes)]);
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded (from the chat)',$2)", [e, title]);
        return e;
      });
      clearCache();
      return { text: `Enquiry recorded (id ${id}).`, undo: { kind: "delete_enquiry", id }, link: `/enquiries/${id}` };
    }
    case "attach_quotation": case "make_quotation": {
      const eid = Number(a.enquiry_id); const lines = a.lines as LineIn[];
      const e = (await one<{ sales_manager_id: number | null; cname: string; place: string | null }>("SELECT e.sales_manager_id, c.name AS cname, c.city AS place FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [eid]))!;
      const rolls = await query<{ id: number }>("SELECT id FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [eid]);
      const own = action === "attach_quotation";
      let no: string, pdf: string | null = null;
      if (own) {
        no = String(a.quote_no);
        const src = safeAttachmentPath(String(a.file_path))!;
        const dir = path.join(ATT_DIR, "manager"); fs.mkdirSync(dir, { recursive: true });
        pdf = path.join(dir, `${e.cname.slice(0, 40)} - ${no.replace(/\//g, "-")}${path.extname(src) || ".pdf"}`);
        fs.copyFileSync(src, pdf);
      } else {
        const def = (await one<{ value: string }>("SELECT value FROM settings WHERE key='quote_default_series'"))?.value?.trim() || "SSPMPL";
        const prefix = `ARLLP/${def}/${financialYear()}/M`; no = fmtQuoteNoQ(prefix, await nextQuoteNumber(new Date(), prefix));
      }
      const sub = lines.reduce((s, l) => s + Number(l.unit_price) * (numv(l.qty) ?? 1), 0);
      const sent = own && a.sent === true;
      const unit = (await one<{ id: number }>("SELECT id FROM units ORDER BY id LIMIT 1"))?.id ?? null;
      const qid = await db.transaction(async (tx) => {
        const q = (await tx.query<{ id: number }>(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, own_pdf, unit_id, sales_name, sales_phone, bill_to_name, bill_to_place, sent_at, sent_to, sent_via, emailed_at, internal_notes)
          VALUES ($1,$2,0,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::timestamptz,$20,$21,$19::timestamptz,$22) RETURNING id`,
          [no, eid, dateOr(a.quote_date, today()), sent ? "sent" : "draft", sub, numv(a.gst_pct) ?? 18, str(a.validity) ?? "15 Days", str(a.delivery) ?? "At earliest", str(a.rate_terms) ?? "Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.", str(a.payment_terms) ?? "50% advance & balance against P.I.", "18% Extra",
           pdf, own, unit, str(a.sales_name), str(a.sales_phone), e.cname, e.place, sent ? (str(a.sent_at) ?? new Date().toISOString()) : null, sent ? str(a.sent_to) : null, sent ? "email" : null,
           own ? "Recorded from the chat (made outside the app)." : "Made from the chat."])).rows[0].id;
        let n = 0;
        for (const l of lines) await tx.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,$2,$3,$4,$5,$6)", [q, ++n, rolls[(l.roll_no ?? n) - 1]?.id ?? null, l.description, numv(l.qty) ?? 1, Number(l.unit_price)]);
        await tx.query("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry') THEN 'quoted' ELSE stage END WHERE id=$1", [eid]);
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [eid, own ? "Quotation recorded (made outside the app)" : "Quotation made (from the chat)", `${no} - Rs ${inr(sub)} ex GST`]);
        return q;
      });
      clearCache();
      return { text: `Quotation ${no} saved${sent ? " and marked sent" : ""}.`, undo: { kind: "delete_quote", id: qid, pdf: own ? pdf : null }, link: own ? `/enquiries/${eid}` : `/quotes/${qid}` };
    }
    case "mark_quote_sent": {
      const q = (await one<{ id: number; status: string; sent_at: string | null; sent_to: string | null; enquiry_id: number }>("SELECT id, status, sent_at::text, sent_to, enquiry_id FROM quotes WHERE quote_no=$1 AND NOT is_test ORDER BY id DESC LIMIT 1", [String(a.quote_no)]))!;
      const at = str(a.sent_at) ?? new Date().toISOString();
      await run("UPDATE quotes SET status='sent', sent_at=$2::timestamptz, emailed_at=$2::timestamptz, sent_via='email', sent_to=COALESCE($3, sent_to) WHERE id=$1", [q.id, at, str(a.sent_to)]);
      await run("UPDATE enquiries SET stage='quoted' WHERE id=$1 AND stage='enquiry'", [q.enquiry_id]);
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation marked sent (from the chat)',$2)", [q.enquiry_id, String(a.quote_no)]);
      clearCache();
      return { text: `${a.quote_no} marked as sent.`, undo: { kind: "restore_quote", id: q.id, status: q.status, sent_at: q.sent_at, sent_to: q.sent_to }, link: `/enquiries/${q.enquiry_id}` };
    }
    case "set_enquiry": {
      const id = Number(a.enquiry_id);
      const before = (await one<A>("SELECT status, lost_reason, sales_manager_id, source, enquiry_date::text AS enquiry_date, enquiry_type FROM enquiries WHERE id=$1", [id]))!;
      const set: string[] = []; const p: unknown[] = [id];
      const add = (col: string, v: unknown) => { p.push(v); set.push(`${col}=$${p.length}`); };
      if (str(a.status)) add("status", a.status);
      if (str(a.lost_reason)) add("lost_reason", a.lost_reason);
      if (numv(a.sales_manager_id)) add("sales_manager_id", a.sales_manager_id);
      if (str(a.source)) add("source", a.source);
      if (str(a.enquiry_date)) add("enquiry_date", a.enquiry_date);
      if (str(a.enquiry_type)) add("enquiry_type", a.enquiry_type);
      await run(`UPDATE enquiries SET ${set.join(", ")} WHERE id=$1`, p);
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Changed from the chat',$2)", [id, set.map((s) => s.split("=")[0]).join(", ")]);
      clearCache();
      return { text: "Enquiry updated.", undo: { kind: "restore_enquiry", id, before }, link: `/enquiries/${id}` };
    }
    case "merge_enquiry": {
      const u = await (async () => { await db.query("BEGIN"); try { const r = await mergeEnquiryRows(db as never, Number(a.from_enquiry_id), Number(a.into_enquiry_id)); await db.query("COMMIT"); return r; } catch (e) { await db.query("ROLLBACK"); throw e; } })();
      clearCache();
      return { text: "Merged.", undo: { kind: "merge_enquiry", u }, link: `/enquiries/${Number(a.into_enquiry_id)}` };
    }
    case "record_po": {
      const id = Number(a.enquiry_id);
      const before = (await one<A>("SELECT stage, status FROM enquiries WHERE id=$1", [id]))!;
      const yy = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
      const soTag = `SO/${String(yy).slice(2)}-${String(yy + 1).slice(2)}/`;
      const mx = (await one<{ n: number | null }>("SELECT max((regexp_replace(so_no, '^.*/', ''))::int) AS n FROM purchase_orders WHERE so_no LIKE $1 AND regexp_replace(so_no, '^.*/', '') ~ '^[0-9]+$'", [`${soTag}%`]))?.n ?? 0;
      let pdf: string | null = null;
      const src = str(a.file_path) ? safeAttachmentPath(String(a.file_path)) : null;
      if (src) { const dir = path.join(ATT_DIR, "manager"); fs.mkdirSync(dir, { recursive: true }); pdf = path.join(dir, `PO ${String(a.po_no).split("/").join("-")}${path.extname(src)}`); fs.copyFileSync(src, pdf); }
      const q = await one<{ id: number }>("SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY id DESC LIMIT 1", [id]);
      const r = (await one<{ id: number }>("INSERT INTO purchase_orders (enquiry_id, quote_id, po_no, po_date, order_type, value, pdf_url, so_no, received_via, notes) VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10) RETURNING id",
        [id, q?.id ?? null, str(a.po_no), str(a.po_date), str(a.order_type), numv(a.value), pdf, `${soTag}${String(mx + 1).padStart(3, "0")}`, str(a.received_via) ?? "email", str(a.notes)]))!;
      await run("UPDATE enquiries SET stage='po', status='won' WHERE id=$1", [id]);
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'PO received (from the chat)',$2)", [id, String(a.po_no)]);
      clearCache();
      return { text: `PO ${a.po_no} recorded.`, undo: { kind: "delete_po", id: r.id, enquiry: id, before }, link: `/enquiries/${id}` };
    }
    case "record_payment": {
      const id = Number(a.enquiry_id);
      const before = (await one<A>("SELECT stage FROM enquiries WHERE id=$1", [id]))!;
      const r = (await one<{ id: number }>("INSERT INTO payments (enquiry_id, paid_on, amount, mode, reference) VALUES ($1,$2::date,$3,$4,$5) RETURNING id", [id, dateOr(a.paid_on, today()), Number(a.amount), str(a.mode), str(a.reference)]))!;
      const t = await one<{ inv: number; paid: number }>("SELECT COALESCE((SELECT sum(amount) FROM invoices WHERE enquiry_id=$1),0)::float8 AS inv, COALESCE((SELECT sum(amount) FROM payments WHERE enquiry_id=$1),0)::float8 AS paid", [id]);
      if (t && t.inv > 0 && t.paid >= t.inv - 1) await run("UPDATE enquiries SET stage='paid' WHERE id=$1", [id]);
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Payment recorded (from the chat)',$2)", [id, String(a.amount)]);
      clearCache();
      return { text: "Payment recorded.", undo: { kind: "delete_payment", id: r.id, enquiry: id, before }, link: `/enquiries/${id}` };
    }
    case "add_sales_manager": {
      const r = (await one<{ id: number }>("INSERT INTO app_users (name, phone, email, role) VALUES ($1,$2,$3,'sales') RETURNING id", [str(a.name), str(a.phone), str(a.email)]))!;
      clearCache();
      return { text: `${a.name} added to the sales managers.`, undo: { kind: "delete_user", id: r.id }, link: "/settings" };
    }
    case "add_contact": {
      const r = (await one<{ id: number }>("INSERT INTO contacts (client_id, name, designation, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id", [Number(a.client_id), str(a.name), str(a.designation), str(a.phone), str(a.email)]))!;
      clearCache();
      return { text: `${a.name} added as a contact.`, undo: { kind: "delete_contact", id: r.id } };
    }
    case "update_client": {
      const id = Number(a.client_id);
      const before = (await one<A>("SELECT address, city, state, gst_no FROM clients WHERE id=$1", [id]))!;
      await run("UPDATE clients SET address=COALESCE($2,address), city=COALESCE($3,city), state=COALESCE($4,state), gst_no=COALESCE($5,gst_no) WHERE id=$1", [id, str(a.address), str(a.city), str(a.state), str(a.gst_no)]);
      clearCache();
      return { text: "Company details updated.", undo: { kind: "restore_client", id, before }, link: `/?client=${id}&m=all&period=all&tally=all` };
    }
    default: throw new Error(`unknown action "${action}"`);
  }
}

export async function undo(u: A): Promise<string> {
  const id = Number(u.id);
  switch (u.kind) {
    case "delete_enquiry":
      await run("DELETE FROM activity WHERE enquiry_id=$1", [id]); await run("DELETE FROM enquiry_rolls WHERE enquiry_id=$1", [id]);
      await run("DELETE FROM enquiries WHERE id=$1", [id]); break;
    case "delete_quote":
      await run("DELETE FROM quote_lines WHERE quote_id=$1", [id]); await run("DELETE FROM quotes WHERE id=$1", [id]);
      if (typeof u.pdf === "string" && u.pdf.startsWith(ATT_DIR)) { try { fs.unlinkSync(u.pdf); } catch { /* already gone */ } }
      break;
    case "restore_quote": await run("UPDATE quotes SET status=$2, sent_at=$3::timestamptz, sent_to=$4 WHERE id=$1", [id, u.status, u.sent_at, u.sent_to]); break;
    case "restore_enquiry": { const b = u.before as A; await run("UPDATE enquiries SET status=$2, lost_reason=$3, sales_manager_id=$4, source=$5, enquiry_date=$6::date, enquiry_type=$7 WHERE id=$1", [id, b.status, b.lost_reason, b.sales_manager_id, b.source, b.enquiry_date, b.enquiry_type]); break; }
    case "merge_enquiry": { await undoMergeEnquiry(await getDb() as never, u.u as never); break; }
    case "delete_po": { await run("DELETE FROM purchase_orders WHERE id=$1", [id]); const b = u.before as A; await run("UPDATE enquiries SET stage=$2, status=$3 WHERE id=$1", [Number(u.enquiry), b.stage, b.status]); break; }
    case "delete_payment": await run("DELETE FROM payments WHERE id=$1", [id]); await run("UPDATE enquiries SET stage=$2 WHERE id=$1", [Number(u.enquiry), (u.before as A).stage]); break;
    case "delete_user": await run("DELETE FROM app_users WHERE id=$1", [id]); break;
    case "delete_contact": await run("DELETE FROM contacts WHERE id=$1", [id]); break;
    case "restore_client": { const b = u.before as A; await run("UPDATE clients SET address=$2, city=$3, state=$4, gst_no=$5 WHERE id=$1", [id, b.address, b.city, b.state, b.gst_no]); break; }
    default: throw new Error("cannot undo this");
  }
  clearCache();
  return "Undone.";
}
