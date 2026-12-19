import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { run } from "@/lib/db";
import { linkOff, shareCosting } from "@/lib/share";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** "Send to MD" on a costing sheet: {enquiry_id} puts the sheet on the link and returns it with the WhatsApp message; {action:"off"} switches the link off.
 *  The outside gatekeeper does not let this address through: it works only from the app itself. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { action?: string; enquiry_id?: number; check?: boolean };
  try {
    if (b.action === "off") { await linkOff(); return NextResponse.json({ ok: true }); }
    const id = Number(b.enquiry_id);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "bad request" }, { status: 400 });
    const r = await shareCosting(id);
    if (!b.check) { const { me } = await actingUser(); await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing link made for the MD',$3)", [id, me?.id ?? null, r.url]); }
    return NextResponse.json({ ok: true, ...r });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
