import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { readPo } from "@/lib/poMatch";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** multipart: file (the PO), enquiry_id (optional: the enquiry the person started from). Returns what was read and the likely enquiry / quotation. Nothing is saved. */
export async function POST(req: Request) {
  try {
    const f = await req.formData();
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose the PO file." }, { status: 400 });
    if (file.size > 30 * 1024 * 1024) return NextResponse.json({ error: "The file is over 30 MB." }, { status: 400 });
    const eid = parseInt(String(f.get("enquiry_id") ?? ""), 10);
    const hint = Number.isFinite(eid) ? (await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [eid]))?.client_id ?? null : null;
    return NextResponse.json({ ok: true, read: await readPo(file.name, Buffer.from(await file.arrayBuffer()), hint) });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
