import { NextResponse } from "next/server";
import { adminOk } from "@/lib/adminAuth";
import { TASKS } from "@/lib/adminTasks";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Runs a named maintenance job inside the running app: { name, args }. Needs this PC and the admin token. */
export async function POST(req: Request) {
  if (!adminOk(req)) return NextResponse.json({ error: "no" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { name?: string; args?: Record<string, unknown> };
  const t = b.name ? TASKS[b.name] : undefined;
  if (!t) return NextResponse.json({ error: "unknown task", known: Object.keys(TASKS) }, { status: 404 });
  try { const r = await t(b.args ?? {}); clearCache(); return NextResponse.json({ ok: true, result: r }); }
  catch (e) { return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 400) }, { status: 500 }); }
}
