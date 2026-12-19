import { NextResponse } from "next/server";
import { rollerNote } from "@/lib/rollerNote";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

/** GET ?roller=&coating=&dia=&fl=&metal=&fresh=1 -> { note } : two or three lines about the roller, from our rules and a web search (asked once per roller and size). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const roller = (u.searchParams.get("roller") ?? "").trim().slice(0, 120);
  if (roller.length < 3) return NextResponse.json({ error: "no roller" }, { status: 400 });
  const num = (k: string) => { const v = Number(u.searchParams.get(k)); return Number.isFinite(v) && v > 0 ? v : null; };
  try {
    const note = await rollerNote({ roller, coating: (u.searchParams.get("coating") ?? "").slice(0, 80), dia: num("dia"), fl: num("fl"), pipeMetal: (u.searchParams.get("metal") ?? "").slice(0, 20) }, u.searchParams.get("fresh") === "1");
    return NextResponse.json({ note });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502 }); }
}
