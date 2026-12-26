import { getDb } from "@/lib/db";
import { clearCache } from "@/lib/cache";
import { mergeEnquiryRows } from "@/lib/enquiryMerge";

export const dynamic = "force-dynamic";

/** POST { from, into } -> everything on enquiry `from` moves to `into`; `from` is hidden as a duplicate. */
export async function POST(req: Request) {
  try {
    const { from, into } = (await req.json()) as { from?: number; into?: number };
    const a = Number(from), b = Number(into);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return Response.json({ error: "Pick two different enquiries." }, { status: 400 });
    const db = await getDb();
    const both = (await db.query<{ id: number; client_id: number }>("SELECT id, client_id FROM enquiries WHERE id = ANY($1::int[])", [[a, b]])).rows;
    if (both.length !== 2) return Response.json({ error: "Enquiry not found." }, { status: 404 });
    await db.query("BEGIN");
    try { await mergeEnquiryRows(db as never, a, b); await db.query("COMMIT"); } catch (e) { await db.query("ROLLBACK"); throw e; }
    clearCache();
    return Response.json({ ok: true, into: b, sameCompany: both[0].client_id === both[1].client_id });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
