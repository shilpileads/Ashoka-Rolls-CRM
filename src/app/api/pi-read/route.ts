import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { clearCache } from "@/lib/cache";
import { addPeople, EMAIL } from "@/lib/docPeople";
import { matchForPi, readForPi, type ReadLine } from "@/lib/piRead";
import { readPoRows } from "@/lib/orderDetail";

export const dynamic = "force-dynamic";
export const maxDuration = 150;

const text = (v: unknown, n = 500) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v: unknown) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
const rows = (v: unknown): ReadLine[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).slice(0, 40)
  .map((l) => ({ description: text(l?.description, 900), roller: text(l?.roller, 80), work: text(l?.work, 20), dia: text(l?.dia, 20), fl: text(l?.fl, 20), qty: text(l?.qty, 20), rate: text(l?.rate, 20) }))
  .filter((l) => l.description || l.roller);

/**
 * The papers a PI is made from (PO, drawings). multipart files[] = read them; nothing is saved.
 * JSON {action:"match"} = the enquiries they could belong to. JSON {action:"details"} = once the enquiry exists, keep the contact and the roller rows on it.
 */
export async function POST(req: Request) {
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const files = (await req.formData()).getAll("files").filter((x): x is File => typeof x !== "string" && x.size > 0).slice(0, 8);
      if (!files.length) return NextResponse.json({ error: "Choose the PO or drawing." }, { status: 400 });
      if (files.some((f) => f.size > 30 * 1024 * 1024)) return NextResponse.json({ error: "A file is over 30 MB." }, { status: 400 });
      const read = await readForPi(await Promise.all(files.map(async (f) => ({ name: f.name, buf: Buffer.from(await f.arrayBuffer()) }))));
      return NextResponse.json({ ok: true, read, match: await matchForPi(read) });
    }
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "match") return NextResponse.json({ ok: true, match: await matchForPi({ company: text(b.company), poNo: text(b.poNo), value: text(b.value), lines: rows(b.lines), challanNo: text(b.challanNo), gstNo: text(b.gstNo, 20), refs: (Array.isArray(b.refs) ? b.refs : []).slice(0, 8).map((x) => text(x, 80)) }) });
    if (b.action === "polines") return NextResponse.json({ ok: true, rows: await readPoRows(num(b.poId) ?? 0) });
    if (b.action === "details") {
      const id = num(b.enquiryId);
      const e = id ? await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [id]) : undefined;
      if (!id || !e) return NextResponse.json({ error: "enquiry not found" }, { status: 404 });
      // the roller rows are written only when the enquiry has none: what is already there is never changed
      if (!(await one("SELECT 1 AS x FROM enquiry_rolls WHERE enquiry_id=$1 LIMIT 1", [id]))) {
        let n = 0;
        for (const l of rows(b.lines)) { n++; await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, price_each, other_spec) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id, n, l.roller || l.description.slice(0, 90), Math.max(1, Math.round(num(l.qty) ?? 1)), num(l.dia), num(l.fl), num(l.rate), l.work || null]); }
      }
      // the GST number and address read or typed are kept on the company when it has none (the tax is chosen from them)
      await run("UPDATE clients SET gst_no=COALESCE(NULLIF(gst_no,''),NULLIF($2,'')), address=COALESCE(NULLIF(address,''),NULLIF($3,'')) WHERE id=$1", [e.client_id, text(b.gstNo, 20).toUpperCase(), text(b.address, 300)]);
      // the challan is noted on the order's PO when it has none
      const cno = text(b.challanNo, 80), cd = text(b.challanDate, 10);
      if (cno) await run("UPDATE purchase_orders SET challan_in_no=$2, challan_in_date=COALESCE(challan_in_date, $3::date) WHERE enquiry_id=$1 AND NULLIF(challan_in_no,'') IS NULL", [id, cno, /^\d{4}-\d{2}-\d{2}$/.test(cd) ? cd : null]);
      const c = text(b.contact, 160);
      if (c) {
        const email = c.match(EMAIL)?.[0] ?? "", phone = /\+?\d[\d \-]{8,}\d/.exec(c.replace(email, ""))?.[0] ?? "";
        const name = c.replace(email, " ").replace(phone, " ").replace(/\b(mob(ile)?|phone|ph|e-?mail|contact)\b\.?(\s*no\.?)?/gi, " ").replace(/[,;:|()\[\]\/<>\-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
        await addPeople(e.client_id, id, [{ name, designation: "", email, phone, add: true, saved: null }], "pi");
      }
      clearCache();
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
