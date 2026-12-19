import { NextResponse } from "next/server";
import { readSavedEnquiry } from "@/lib/enquiryReader";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Reads a saved enquiry (message + drawings) onto its roller lines. Body: { id, force? }. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { id?: number; force?: boolean };
  const id = Number(b.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "bad id" }, { status: 400 });
  const r = await readSavedEnquiry(id, { force: !!b.force }).catch((e) => ({ read: false, rolls: 0, note: String(e).slice(0, 200) }));
  if (r.read) clearCache();
  return NextResponse.json(r);
}
