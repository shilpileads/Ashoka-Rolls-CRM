import { NextResponse } from "next/server";
import { run } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The "Working sheet" link and note of a quotation: where its costing was worked out, and what was changed and why (for quotations made outside the quotation desk). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { id?: number; url?: string; note?: string };
  const id = Number(b.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "no quotation" }, { status: 400 });
  const url = String(b.url ?? "").trim().slice(0, 600);
  if (url && !/^https?:\/\//i.test(url)) return NextResponse.json({ error: "The link must start with https://" }, { status: 400 });
  await run("UPDATE quotes SET working_sheet_url=$2, working_note=$3 WHERE id=$1", [id, url || null, String(b.note ?? "").trim().slice(0, 2000) || null]);
  return NextResponse.json({ ok: true });
}
