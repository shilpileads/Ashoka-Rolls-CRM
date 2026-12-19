import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { one, query, run } from "./db";
import { ATT_DIR } from "./files";
import { clearCache } from "./cache";
import { enquiryFromPo } from "./poNewCompany";

const txt = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);
const numOf = (v: FormDataEntryValue | null) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
const dateOf = (v: FormDataEntryValue | null) => { const t = txt(v); return t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null; };

/**
 * A purchase order, as simply as it can be: the file (any kind) is the PO and everything else is optional.
 * Used by the PO screen and by the mail labels, so both record a PO the same way. Fields: enquiry_id, file, the order details (see below); edit_id = change an existing PO (the file is then optional).
 * A company (or an order) that is not in the app yet: no enquiry_id, but new_company and new_type; the company and its enquiry are made from the PO.
 * For jobwork the job order number is the PO number; the job card, the challan the rollers came in on, the day they arrived and our unit are kept too.
 */
export async function savePo(f: FormData, by: number | null): Promise<{ status: number; body: { ok?: boolean; error?: string; id?: number; enquiryId?: number; madeNew?: boolean } }> {
  try {
        let eid = parseInt(String(f.get("enquiry_id") ?? ""), 10);
    let e = Number.isFinite(eid) ? await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [eid]) : undefined;
    const newCompany = txt(f.get("new_company"));
    if (!e && (Number.isFinite(eid) || !newCompany)) return { status: 404, body: { error: Number.isFinite(eid) ? "That enquiry was not found." : "Say which company this PO is for." } };
    if (!e && newCompany!.replace(/^\s*m\/s\.?\s*/i, "").trim().length < 3) return { status: 400, body: { error: "Type the company name." } };
    const editId = parseInt(String(f.get("edit_id") ?? ""), 10);
    const file = f.get("file");
    const has = file instanceof File && file.size > 0;
    if (!has && !Number.isFinite(editId)) return { status: 400, body: { error: "Choose the PO file (a photo, PDF, Word or any other file)." } };
    if (has && (file as File).size > 30 * 1024 * 1024) return { status: 400, body: { error: "The file is over 30 MB." } };
    for (const k of ["po_date", "delivery_date", "challan_in_date", "received_on"]) { const t = txt(f.get(k)); if (t && !dateOf(f.get(k))) return { status: 400, body: { error: "One of the dates is not valid." } }; }
    let madeNew = false;
    if (!e) {
      if (Number.isFinite(editId)) return { status: 404, body: { error: "That PO was not found." } };
      const made = await enquiryFromPo(f, newCompany!, by);
      eid = made.enquiryId; e = { client_id: made.clientId }; madeNew = true;
    }
    let saved: string | null = null, name = "";
    if (has) {
      const dir = path.join(ATT_DIR, "po", new Date().toISOString().slice(0, 7));
      fs.mkdirSync(dir, { recursive: true });
      name = (file as File).name.replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "PO";
      saved = path.join(dir, `${crypto.randomBytes(4).toString("hex")}_${name}`);
      fs.writeFileSync(saved, Buffer.from(await (file as File).arrayBuffer()));
    }
    const poNo = txt(f.get("po_no")), poDate = dateOf(f.get("po_date")), value = numOf(f.get("value")), via = txt(f.get("received_via")) ?? "email";
    // fields added by hand: a name and a value each
    let extraJson: string | null = null;
    try {
      const raw = JSON.parse(String(f.get("extra_json") ?? "[]"));
      const list = (Array.isArray(raw) ? raw : []).map((x: { label?: unknown; value?: unknown }) => ({ label: String(x?.label ?? "").trim().slice(0, 60), value: String(x?.value ?? "").trim().slice(0, 500) })).filter((x) => x.label || x.value).slice(0, 30);
      extraJson = list.length ? JSON.stringify(list) : null;
    } catch { extraJson = null; }
    const d = {
      delivery_date: dateOf(f.get("delivery_date")), payment_terms: txt(f.get("payment_terms")), bill_name: txt(f.get("bill_name")), gst_no: txt(f.get("gst_no")), contact: txt(f.get("contact")),
      bill_address: txt(f.get("bill_address")), delivery_address: txt(f.get("delivery_address")), notes: txt(f.get("notes")),
      extra_json: extraJson, job_card_no: txt(f.get("job_card_no")), challan_in_no: txt(f.get("challan_in_no")), challan_in_date: dateOf(f.get("challan_in_date")), received_on: dateOf(f.get("received_on")), unit: txt(f.get("unit")),
    };
    const DATE_COLS = new Set(["delivery_date", "challan_in_date", "received_on"]);
    const cols = Object.keys(d) as (keyof typeof d)[];
    let id: number;
    if (Number.isFinite(editId)) {
      const cur = await one<{ id: number }>("SELECT id FROM purchase_orders WHERE id=$1 AND enquiry_id=$2", [editId, eid]);
      if (!cur) return { status: 404, body: { error: "That PO was not found." } };
      await run(
        `UPDATE purchase_orders SET po_no=$2, po_date=$3::date, value=$4, received_via=$5, pdf_url=COALESCE($6, pdf_url), ${cols.map((c, i) => `${c}=$${i + 7}${DATE_COLS.has(c) ? "::date" : ""}`).join(", ")} WHERE id=$1`,
        [cur.id, poNo, poDate, value, via, saved, ...cols.map((c) => d[c])]);
      id = cur.id;
    } else {
      const yy = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
      const soTag = `SO/${String(yy).slice(2)}-${String(yy + 1).slice(2)}/`;
      const mx = (await query<{ n: number | null }>("SELECT max((regexp_replace(so_no, '^.*/', ''))::int) AS n FROM purchase_orders WHERE so_no LIKE $1 AND regexp_replace(so_no, '^.*/', '') ~ '^[0-9]+$'", [`${soTag}%`]))[0]?.n ?? 0;
      // the quotation it is for: the one whose amount (with or without GST) equals the PO value, else the latest live one
      const q = (value ? await one<{ id: number }>(
        "SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' AND (abs(subtotal-$2)/GREATEST(subtotal,1) < 0.005 OR abs(subtotal*(1+COALESCE(gst_pct,18)/100)-$2)/GREATEST(subtotal,1) < 0.005) ORDER BY revision DESC, id DESC LIMIT 1", [eid, value]) : undefined)
        ?? await one<{ id: number }>("SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC LIMIT 1", [eid]);
      const r = await one<{ id: number }>(
        `INSERT INTO purchase_orders (enquiry_id, quote_id, po_no, po_date, value, pdf_url, so_no, received_via, ${cols.join(", ")})
         VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,${cols.map((c, i) => `$${i + 9}${DATE_COLS.has(c) ? "::date" : ""}`).join(",")}) RETURNING id`,
        [eid, q?.id ?? null, poNo, poDate, value, saved, `${soTag}${String(mx + 1).padStart(3, "0")}`, via, ...cols.map((c) => d[c])]);
      id = r!.id;
      await run("UPDATE enquiries SET stage='po', status='won' WHERE id=$1", [eid]);
    }
    // the order lines (what was ordered: roller, kind of work, size, quantity, rate); the PO value follows the lines when it was left empty
    try {
      const raw = JSON.parse(String(f.get("lines_json") ?? "null"));
      if (Array.isArray(raw)) {
        const n = (v: unknown) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
        const ls = raw.map((x: Record<string, unknown>) => ({ description: String(x.description ?? "").trim().slice(0, 1000), roller: String(x.roller ?? "").trim().slice(0, 120), work: String(x.work ?? "").trim().slice(0, 40), dia: n(x.dia), fl: n(x.fl), qty: n(x.qty), rate: n(x.rate), hsn: String(x.hsn ?? "").trim().slice(0, 12) }))
          .filter((x) => x.description || x.roller || x.qty || x.rate).slice(0, 60);
        await run("DELETE FROM po_lines WHERE po_id=$1", [id]);
        let k = 0;
        for (const l of ls) { k++; await run("INSERT INTO po_lines (po_id, line_no, description, roller, work, dia, fl, qty, rate, hsn) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id, k, l.description, l.roller, l.work, l.dia, l.fl, l.qty, l.rate, l.hsn]); }
      }
    } catch { /* the lines are optional: a bad list is ignored, the PO itself is saved */ }
    // a job card that is already in the app for this job card number: tie it to this PO and fill in what it lacks (nothing is overwritten, no job card is made here)
    if (d.job_card_no) {
      await run(
        `UPDATE jobcards SET po_id=COALESCE(po_id,$2), enquiry_id=COALESCE(enquiry_id,$3), po_ref=COALESCE(po_ref,$4), challan_in_no=COALESCE(challan_in_no,$5), challan_in_date=COALESCE(challan_in_date,$6::date), received_on=COALESCE(received_on,$7::date)
         WHERE lower(job_no)=lower($1)`, [d.job_card_no, id, eid, poNo, d.challan_in_no, d.challan_in_date, d.received_on]).catch(() => undefined);
    }
    if (saved) await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'po',$3,$4)", [eid, e.client_id, name, "file:///" + saved.replace(/\\/g, "/")]);
    await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,$3,$4)", [eid, by, Number.isFinite(editId) ? "PO updated" : "PO received", poNo ?? name]);
    clearCache();
    return { status: 200, body: { ok: true, id, enquiryId: eid, madeNew } };
  } catch (err) { return { status: 400, body: { error: err instanceof Error ? err.message : "failed" } }; }
}
