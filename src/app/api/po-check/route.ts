import { NextResponse } from "next/server";
import { runCheck, saveStatus } from "@/lib/poCheck";

export const dynamic = "force-dynamic";
export const maxDuration = 160;

/** POST { action: "run", pos: [ids], against, force? } -> the comparison (several POs are added together);  { action: "status", pos, against, status, note } -> what the person decided about it. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { action?: string; pos?: number[]; po?: number; against?: string; force?: boolean; status?: string; note?: string };
  const pos = (Array.isArray(b.pos) ? b.pos : b.po != null ? [b.po] : []).map(Number).filter((n) => Number.isInteger(n));
  const against = String(b.against ?? "");
  if (!pos.length || pos.length > 6 || !/^(pi|quote)-\d+$/.test(against)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  if (b.action === "status") { await saveStatus(pos, against, String(b.status ?? ""), String(b.note ?? "")); return NextResponse.json({ ok: true }); }
  return NextResponse.json(await runCheck(pos, against, !!b.force));
}
