import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { processSheet, type SheetResult } from "@/lib/jobworkSheets";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST multipart { files[], mode: "preview" | "apply", force?: "1" } : reads the daily Ghaziabad / Ahmedabad Excel sheets (it tells which is which) and shows or makes the update. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const f = await req.formData().catch(() => null);
  const files = (f?.getAll("files") ?? []).filter((x): x is File => typeof x !== "string" && x.size > 0);
  if (!files.length) return NextResponse.json({ error: "Choose the Excel sheet(s) first." }, { status: 400 });
  const mode = f?.get("mode") === "apply" ? "apply" : "preview"; const force = f?.get("force") === "1";
  const results: SheetResult[] = []; const seen = new Set<string>();
  for (const file of files) {
    const buf = Buffer.from(await file.arrayBuffer());
    const r = await processSheet(buf, file.name, mode, { force, by: me.name });
    if (r.unit && seen.has(r.unit) && !r.error) { r.error = `Two ${r.unit} sheets were chosen. Pick one of them.`; r.applied = false; }
    else if (r.unit && !r.error) seen.add(r.unit);
    results.push(r);
  }
  return NextResponse.json({ results });
}
