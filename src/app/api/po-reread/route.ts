import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { safeAttachmentPath } from "@/lib/files";
import { readPo } from "@/lib/poMatch";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** GET ?po=ID -> reads the PO file already saved for that PO (the same reading as an upload) so its empty details can be offered. Nothing is saved or changed. */
export async function GET(req: Request) {
  try {
    const id = parseInt(new URL(req.url).searchParams.get("po") ?? "", 10);
    const po = Number.isFinite(id) ? await one<{ pdf_url: string | null; client_id: number }>("SELECT o.pdf_url, e.client_id FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE o.id=$1", [id]) : undefined;
    if (!po?.pdf_url) return NextResponse.json({ error: "That PO has no saved file." }, { status: 404 });
    let p = po.pdf_url;
    if (/^file:\/\//i.test(p)) p = decodeURIComponent(p.replace(/^file:\/+/i, ""));
    const safe = safeAttachmentPath(p);
    if (!safe || !fs.existsSync(safe) || !fs.statSync(safe).isFile()) return NextResponse.json({ error: "The saved PO file was not found." }, { status: 404 });
    const name = path.basename(safe).replace(/^[0-9a-f]{8}_/, "");
    return NextResponse.json({ ok: true, read: await readPo(name, fs.readFileSync(safe), po.client_id) });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
