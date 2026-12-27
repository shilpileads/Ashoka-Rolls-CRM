import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { adminOk } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** READ-ONLY SQL on the running app's own database: { sql }. One SELECT / WITH statement, run in a read-only transaction, at most 500 rows. */
export async function POST(req: Request) {
  if (!adminOk(req)) return NextResponse.json({ error: "no" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { sql?: string };
  const sql = String(b.sql ?? "").trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(sql) || sql.includes(";") || /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|call|lock|execute|set)\b/i.test(sql.replace(/'[^']*'/g, "''")))
    return NextResponse.json({ error: "only one read-only SELECT is allowed here" }, { status: 400 });
  try {
    const db = await getDb();
    const rows = await db.transaction(async (tx) => { await tx.query("SET TRANSACTION READ ONLY"); return (await tx.query(sql)).rows; });
    return NextResponse.json({ n: rows.length, rows: rows.slice(0, 500) });
  } catch (e) { return NextResponse.json({ error: String((e as Error).message ?? e).slice(0, 300) }, { status: 400 }); }
}
