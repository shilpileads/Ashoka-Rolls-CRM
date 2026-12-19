import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { isApprover } from "@/lib/auth";
import { approveCosting, getCosting, resetCosting, saveCosting, unapproveCosting } from "@/lib/costDash/store";
import { clearCache } from "@/lib/cache";
import { run } from "@/lib/db";
import { copyCosting, costAllLines } from "@/lib/costDash/bulk";
import type { JobWorkInput, NewRollInput } from "@/lib/costDash/types";

export const dynamic = "force-dynamic";

/** Save / approve / withdraw approval of the costing of one enquiry roller line. The result is always recomputed on the server. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { approver_id?: number; action?: string; enquiry_id?: number; roll_id?: number | null; kind?: string; inputs?: unknown; typed?: unknown };
  const enquiryId = Number(b.enquiry_id), rollId = b.roll_id == null ? null : Number(b.roll_id);
  if (!Number.isInteger(enquiryId) || (rollId != null && !Number.isInteger(rollId))) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { me } = await actingUser();
  if (b.action === "reset") {
    const r = await resetCosting(enquiryId, rollId, me?.id ?? null, me?.role === "admin");
    clearCache();
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 403 });
  }
  if (b.action === "cost_all") {
    try { const r = await costAllLines(enquiryId, me?.id ?? null); clearCache(); return NextResponse.json({ ok: true, ...r }); }
    catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not cost the lines" }, { status: 400 }); }
  }
  if (b.action === "copy") {
    const from = Number((b as { from_roll_id?: number }).from_roll_id);
    if (rollId == null || !Number.isInteger(from)) return NextResponse.json({ error: "bad request" }, { status: 400 });
    try { const r = await copyCosting(enquiryId, rollId, from, me?.id ?? null); clearCache(); return NextResponse.json({ ok: true, total: r.total }); }
    catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not copy" }, { status: 400 }); }
  }
  if (b.action === "set_kind") {
    const wk = (b as { work_kind?: string }).work_kind;
    if (rollId == null || (wk !== "new_roll" && wk !== "job_work")) return NextResponse.json({ error: "bad request" }, { status: 400 });
    await run("UPDATE enquiry_rolls SET work_kind=$3 WHERE id=$2 AND enquiry_id=$1", [enquiryId, rollId, wk]);
    clearCache();
    return NextResponse.json({ ok: true });
  }
  if (b.action === "save") {
    if (b.kind !== "new_roll" && b.kind !== "job_work") return NextResponse.json({ error: "bad kind" }, { status: 400 });
    if (!b.inputs || typeof b.inputs !== "object") return NextResponse.json({ error: "bad inputs" }, { status: 400 });
    const typed = Array.isArray(b.typed) ? b.typed.filter((x) => typeof x === "string").slice(0, 60) as string[] : [];
    const r = await saveCosting({ enquiryId, rollId, kind: b.kind, inputs: b.inputs as NewRollInput | JobWorkInput, typed, userId: me?.id ?? null });
    clearCache();
    const c = await getCosting(enquiryId, rollId);
    return NextResponse.json({ ok: true, total: r.total, status: c?.status ?? "draft" });
  }
  // approval is the MD's / an admin's decision
  if (b.action === "approve" || b.action === "unapprove") {
    if (!me || !isApprover(me.role)) return NextResponse.json({ error: "Only the MD or the admin can approve a costing." }, { status: 403 });
    if (b.action === "approve") { const r = await approveCosting(enquiryId, rollId, Number.isInteger(Number(b.approver_id)) && Number(b.approver_id) > 0 ? Number(b.approver_id) : me.id, me.name); clearCache(); return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 }); }
    await unapproveCosting(enquiryId, rollId, me.id); clearCache();
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "bad request" }, { status: 400 });
}
