import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { run } from "@/lib/db";
import { loadTables, saveTableVersion } from "@/lib/costDash/store";
import { clearCache } from "@/lib/cache";
import type { RateLine } from "@/lib/costDash/types";

export const dynamic = "force-dynamic";

const txt = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };

/**
 * Adds ONE new roller + coating line to the rate card, from the costing sheet: all its fields (section, roller, coating, thickness, hardness, Min and Std rate per sq cm).
 * It is appended to the costing rate card (a new table version; the old lines keep their place, so no saved costing moves) and to the older rate card the quotation pages read.
 * Admin only. If the same roller + coating is already there, nothing is written and that line is returned.
 */
export async function POST(req: Request) {
  const { me } = await actingUser();
  if (!me || me.role !== "admin") return NextResponse.json({ error: "Only an admin can add a roller to the rate card." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const section = txt(b.section, 60) || "Other", roller = txt(b.roller, 120), coating = txt(b.coating, 80);
  const thickness = txt(b.thickness, 30) || null,   // kept exactly as typed ("25", "12-15", "100 micron"): a figure with a unit is shown with its own unit, a plain one is mm
   hardness = txt(b.hardness, 40) || null;
  const min = num(b.min), std = num(b.std);
  if (roller.length < 3) return NextResponse.json({ error: "Type the roller name." }, { status: 400 });
  if (coating.length < 2) return NextResponse.json({ error: "Type the coating name." }, { status: 400 });
  if (Number.isNaN(min) || Number.isNaN(std)) return NextResponse.json({ error: "The rates must be numbers (Rs per sq cm)." }, { status: 400 });

  const { tables } = await loadTables();
  const same = (a: string, c: string) => a.trim().toLowerCase() === c.trim().toLowerCase();
  const have = tables.rateCard.findIndex((x) => same(x.roller, roller) && same(x.coating, coating));
  if (have >= 0) return NextResponse.json({ ok: true, index: have, existed: true });

  const line: RateLine = { section, roller, coating, thickness, hardness, min, std };
  const next = [...tables.rateCard, line];                       // appended: every earlier line keeps its position
  await saveTableVersion("rateCard", next, me.id, `Added roller "${roller}" with ${coating}, from the costing sheet`);
  // the older rate card (read by the quotation pages and the enquiry reader)
  await run(
    `INSERT INTO rate_card (job_type, work_type, section, roll_type, coating, thickness, hardness, min_rate, std_rate, rate_unit, notes)
     VALUES ('Job Work', 'Recoating', $1, $2, $3, $4, $5, $6, $7, 'Rs / sq cm', 'Added from the costing sheet')`,
    [/section$/i.test(section) ? section : `${section} Section`, roller, coating, thickness ?? "", hardness ?? "", min == null ? "" : String(min), std == null ? "" : String(std)]);
  clearCache();
  return NextResponse.json({ ok: true, index: next.length - 1, existed: false });
}
