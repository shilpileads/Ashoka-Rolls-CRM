import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { run } from "@/lib/db";

export const dynamic = "force-dynamic";

/** POST { id, note } : saves the internal "how this price was arrived at" note of a quotation. It never prints and is never sent to the client. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const b = await req.json().catch(() => null) as { id?: number; note?: string } | null;
  const id = Number(b?.id); if (!id) return NextResponse.json({ error: "No quotation." }, { status: 400 });
  const note = String(b?.note ?? "").trim().slice(0, 6000);
  await run("UPDATE quotes SET internal_notes=$2, editor=CASE WHEN editor IS NULL THEN NULL ELSE jsonb_set(editor, '{notes}', to_jsonb($2::text)) END WHERE id=$1", [id, note]);
  return NextResponse.json({ ok: true });
}
