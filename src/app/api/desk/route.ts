import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Small document store for the quotation desk page: collection + id -> JSON. Saved in the app database, so records survive restarts and sit next to the rest of the data. */
let ready: Promise<unknown> | null = null;
const init = () => (ready ??= query("CREATE TABLE IF NOT EXISTS desk_docs (collection text NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated bigint NOT NULL, PRIMARY KEY (collection, id))"));

export async function GET(req: Request) {
  try {
    await init();
    const u = new URL(req.url), c = u.searchParams.get("c") ?? "", id = u.searchParams.get("id");
    if (!c) return Response.json({ error: "collection missing" }, { status: 400 });
    if (id) {
      const r = await query<{ data: unknown }>("SELECT data FROM desk_docs WHERE collection=$1 AND id=$2", [c, id]);
      return Response.json({ exists: r.length > 0, data: r[0]?.data ?? null });
    }
    const r = await query<{ id: string; data: unknown }>("SELECT id, data FROM desk_docs WHERE collection=$1 ORDER BY updated DESC", [c]);
    return Response.json({ docs: r });
  } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 }); }
}

export async function POST(req: Request) {
  try {
    await init();
    const { op, c, id, data } = (await req.json()) as { op: "set" | "delete"; c: string; id: string; data?: unknown };
    if (!c || !id) return Response.json({ error: "collection and id needed" }, { status: 400 });
    if (op === "delete") await query("DELETE FROM desk_docs WHERE collection=$1 AND id=$2", [c, id]);
    else await query("INSERT INTO desk_docs (collection, id, data, updated) VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (collection, id) DO UPDATE SET data=EXCLUDED.data, updated=EXCLUDED.updated", [c, id, JSON.stringify(data ?? {}), Date.now()]);
    return Response.json({ ok: true });
  } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 }); }
}
