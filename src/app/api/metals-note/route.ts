import { NextResponse } from "next/server";
import { metalsNote } from "@/lib/metalsNote";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** GET ?roller=&coating=&dia=&fl=&pipe=&hub=&shaft=&why=&thk=&fresh=1 -> { note } : two lines on what the metals of this roller are normally, and whether the sheet's choice agrees (asked once per roller, size and choice). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const roller = (u.searchParams.get("roller") ?? "").trim().slice(0, 120);
  if (roller.length < 3) return NextResponse.json({ error: "no roller" }, { status: 400 });
  const num = (k: string) => { const v = Number(u.searchParams.get(k)); return Number.isFinite(v) && v > 0 ? v : null; };
  const txt = (k: string, n: number) => (u.searchParams.get(k) ?? "").slice(0, n);
  try {
    const note = await metalsNote({ roller, coating: txt("coating", 80), dia: num("dia"), fl: num("fl"), pipe: txt("pipe", 20), hub: txt("hub", 20), shaft: txt("shaft", 20), why: txt("why", 80), thk: num("thk") }, u.searchParams.get("fresh") === "1");
    return NextResponse.json({ note });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502 }); }
}
