import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** The sales manager(s) of a whole company: a main manager and, optionally, a second one.
 *  - main only: that manager goes on every enquiry of the company.
 *  - main + second: enquiries already with either of them stay; the others (nobody, or someone else) go to the main manager.
 *  Each enquiry that changes gets a line in its activity log ("old -> new"), so it can be undone by hand. A plain address (not a server action). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { client_id?: number; manager_id?: number | null; second_id?: number | null };
  const cid = b.client_id;
  if (!Number.isInteger(cid)) return NextResponse.json({ error: "no company" }, { status: 400 });
  const mid = b.manager_id == null ? null : b.manager_id;
  let sid = b.second_id == null ? null : b.second_id;
  if ((mid !== null && !Number.isInteger(mid)) || (sid !== null && !Number.isInteger(sid))) return NextResponse.json({ error: "bad manager" }, { status: 400 });
  if (mid === null) sid = null;   // a second manager needs a main one
  if (sid === mid) sid = null;
  const db = await getDb();
  const names = new Map<number, string>();
  for (const id of [mid, sid]) {
    if (id === null) continue;
    const u = (await db.query("SELECT name FROM app_users WHERE id=$1 AND active AND role='sales'", [id])).rows[0] as { name: string } | undefined;
    if (!u) return NextResponse.json({ error: "not a sales manager" }, { status: 400 });
    names.set(id, u.name);
  }
  const to = mid === null ? "no one" : names.get(mid)!;
  let changed = 0;
  await db.transaction(async (tx) => {
    const prev = ((await tx.query("SELECT second_manager_id AS s FROM clients WHERE id=$1", [cid])).rows[0] as { s: number | null } | undefined)?.s ?? null;
    await tx.query("UPDATE clients SET sales_manager_id=$2, second_manager_id=$3 WHERE id=$1", [cid, mid, sid]);
    const rows = (sid === null
      ? await tx.query("SELECT e.id, u.name AS old FROM enquiries e LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.sales_manager_id IS DISTINCT FROM $2::int", [cid, mid])
      : await tx.query("SELECT e.id, u.name AS old FROM enquiries e LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND (e.sales_manager_id IS NULL OR e.sales_manager_id NOT IN ($2::int, $3::int))", [cid, mid, sid])
    ).rows as { id: number; old: string | null }[];
    for (const r of rows) {
      await tx.query("UPDATE enquiries SET sales_manager_id=$2 WHERE id=$1", [r.id, mid]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Sales manager set for the whole company',$2)", [r.id, `${r.old ?? "Unassigned"} -> ${to}`]);
    }
    changed = rows.length;
    // the second manager: put on every enquiry that has none (or has the main manager there); take away the one that was the company's old second
    if (sid !== null) await tx.query("UPDATE enquiries SET second_manager_id=$2 WHERE client_id=$1 AND duplicate_of IS NULL AND (second_manager_id IS NULL OR second_manager_id=sales_manager_id)", [cid, sid]);
    else if (prev !== null) await tx.query("UPDATE enquiries SET second_manager_id=NULL WHERE client_id=$1 AND duplicate_of IS NULL AND second_manager_id=$2", [cid, prev]);
  });
  clearCache();
  return NextResponse.json({ ok: true, changed });
}
