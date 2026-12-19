import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { patchCached } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** The "Reviewed" tick and the "Mark these as reviewed" button. A plain address (not a server action) so a page left open across an app update still saves. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { ids?: number[]; on?: boolean };
  const ids = (b.ids ?? []).filter((n) => Number.isInteger(n)).slice(0, 700);
  if (!ids.length) return NextResponse.json({ error: "no enquiry" }, { status: 400 });
  const db = await getDb(); // straight to the database: run() would throw the whole cache away
  if (b.on === false) await db.query("UPDATE enquiries SET reviewed_at = NULL WHERE id = ANY($1::int[])", [ids]);
  else await db.query("UPDATE enquiries SET reviewed_at = COALESCE(reviewed_at, now()) WHERE id = ANY($1::int[])", [ids]);
  const set = new Set(ids); // the cached tracker rows are changed in place: a tick must not make the next click rebuild everything
  // both remembered copies of the tracker rows (the light list and the heavy per-row detail) carry the tick
  for (const prefix of ["erows:", "edetail:"]) patchCached(prefix, (v) => { if (Array.isArray(v)) for (const r of v as { id: number; reviewed: boolean }[]) if (set.has(r.id)) r.reviewed = b.on !== false; });
  return NextResponse.json({ ok: true, n: ids.length });
}
