import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** The "x" next to a file or link in the tracker's Files/drawing list: it is taken off THIS enquiry. The file itself stays on disk, and the activity log keeps its name and address, so nothing is lost for good. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { doc_id?: number; enquiry_id?: number };
  if (!Number.isInteger(b.doc_id) || !Number.isInteger(b.enquiry_id)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const d = await one<{ id: number; name: string | null; url: string; kind: string }>("SELECT id, name, url, kind FROM documents WHERE id=$1 AND enquiry_id=$2", [b.doc_id, b.enquiry_id]);
  if (!d) return NextResponse.json({ error: "not found" }, { status: 404 });
  await run("DELETE FROM documents WHERE id=$1", [d.id]);
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'File removed',$2)", [b.enquiry_id, `${d.name ?? d.kind} | ${d.url}`.slice(0, 400)]);
  clearCache();
  return NextResponse.json({ ok: true });
}
