import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { saveTableVersion } from "@/lib/costDash/store";
import { SEED_TABLES } from "@/lib/costDash/seed";
import { TABLE_NAMES, type TableName } from "@/lib/costDash/types";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** Saves a NEW VERSION of one lookup table (never overwrites: old costings keep the version they used). Admin only. Rows must have the same fields and types as the original table. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  if (!me || me.role !== "admin") return NextResponse.json({ error: "Only an admin can change the costing tables." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { name?: string; data?: unknown; note?: string };
  const name = b.name as TableName;
  if (!TABLE_NAMES.includes(name) || !Array.isArray(b.data) || !b.data.length || b.data.length > 200) return NextResponse.json({ error: "bad table" }, { status: 400 });
  const model = (SEED_TABLES[name] as unknown as Record<string, unknown>[])[0];
  for (const row of b.data as Record<string, unknown>[]) {
    if (!row || typeof row !== "object") return NextResponse.json({ error: "bad row" }, { status: 400 });
    for (const [k, v] of Object.entries(model)) {
      if (!(k in row)) return NextResponse.json({ error: `a row is missing "${k}"` }, { status: 400 });
      const ok = typeof v === "number" ? row[k] === null || (typeof row[k] === "number" && Number.isFinite(row[k] as number)) : v === null ? row[k] === null || typeof row[k] === "string" || typeof row[k] === "number" : typeof row[k] === "string";
      if (!ok) return NextResponse.json({ error: `"${k}" has a wrong value` }, { status: 400 });
    }
    for (const k of Object.keys(row)) if (!(k in model)) return NextResponse.json({ error: `unknown field "${k}"` }, { status: 400 });
  }
  const v = await saveTableVersion(name, b.data, me.id, String(b.note ?? ""));
  clearCache();
  return NextResponse.json({ ok: true, version: v });
}
