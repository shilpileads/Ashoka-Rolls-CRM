import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { savePo } from "@/lib/poSave";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The PO screen's save: see lib/poSave. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  try {
    const r = await savePo(await req.formData(), me?.id ?? null);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) { return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 }); }
}
