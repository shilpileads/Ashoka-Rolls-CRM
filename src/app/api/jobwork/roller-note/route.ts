import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { run } from "@/lib/db";
import { ensureRollerNotes } from "@/lib/jobworkNotes";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** POST { id, ready?: boolean, note?: string } : marks a roller ready (or not) and/or saves its note, with who and when. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; ready?: unknown; note?: unknown };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "bad roller" }, { status: 400 });
  await ensureRollerNotes();
  if (typeof b.ready === "boolean") {
    await run("UPDATE jobcard_rollers SET ready=$2, ready_on=CASE WHEN $2 THEN current_date ELSE NULL END WHERE id=$1", [id, b.ready]);
  }
  if (typeof b.note === "string") {
    const note = b.note.replace(/\s+/g, " ").trim().slice(0, 500);
    await run("UPDATE jobcard_rollers SET note=$2, note_by=CASE WHEN $2='' THEN NULL ELSE $3 END, note_at=CASE WHEN $2='' THEN NULL ELSE now() END WHERE id=$1", [id, note || "", me.name]);
  }
  clearCache();
  return NextResponse.json({ ok: true, by: me.name });
}
