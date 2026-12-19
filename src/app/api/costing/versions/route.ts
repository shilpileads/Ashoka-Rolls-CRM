import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { listVersions, quotedPrices, recordVersion, updateVersion } from "@/lib/costDash/store";
import type { JobWorkInput, NewRollInput } from "@/lib/costDash/types";

export const dynamic = "force-dynamic";

const ids = (e: unknown, r: unknown) => { const enquiryId = Number(e), rollId = r == null || r === "" ? null : Number(r); return Number.isInteger(enquiryId) && enquiryId > 0 && (rollId == null || Number.isInteger(rollId)) ? { enquiryId, rollId } : null; };

/** The kept versions of one roller's costing, oldest first. */
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams;
  const k = ids(u.get("enquiry"), u.get("roll"));
  if (!k) return NextResponse.json({ error: "bad request" }, { status: 400 });
  return NextResponse.json({ versions: await listVersions(k.enquiryId, k.rollId), quoted: await quotedPrices(k.enquiryId, k.rollId) });
}

/** Records the figures sent as a version, or (action "update") changes a saved one, keeping what it held. The costing itself is not touched and nothing is approved. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { action?: string; version_id?: number; enquiry_id?: number; roll_id?: number | null; kind?: string; inputs?: unknown; typed?: unknown; note?: unknown; original?: unknown; made_at?: unknown };
  const k = ids(b.enquiry_id, b.roll_id);
  if (!k || (b.kind !== "new_roll" && b.kind !== "job_work") || !b.inputs || typeof b.inputs !== "object") return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { me } = await actingUser();
  if (b.action === "update") {
    try { await updateVersion({ ...k, versionId: Number(b.version_id), inputs: b.inputs as NewRollInput | JobWorkInput, typed: Array.isArray(b.typed) ? b.typed.filter((x) => typeof x === "string").slice(0, 60) as string[] : [], userId: me?.id ?? null }); }
    catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not save it" }, { status: 400 }); }
    return NextResponse.json({ ok: true });
  }
  const at = typeof b.made_at === "string" && !Number.isNaN(Date.parse(b.made_at)) ? new Date(b.made_at).toISOString() : null;
  try {
    await recordVersion({ ...k, kind: b.kind, inputs: b.inputs as NewRollInput | JobWorkInput, typed: Array.isArray(b.typed) ? b.typed.filter((x) => typeof x === "string").slice(0, 60) as string[] : [], note: String(b.note ?? "").trim().slice(0, 400), original: b.original === true, userId: me?.id ?? null, madeAt: at });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not record it" }, { status: 400 }); }
  return NextResponse.json({ ok: true });
}
