import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { one, run } from "@/lib/db";
import { actingUser } from "@/lib/session";
import { shareKeyOk } from "@/lib/auth";

export const dynamic = "force-dynamic";
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Takes one version (revision) of a PI away. The PI and its lines are first copied to removed_pis, so it can be brought back.
 *  Never the only version of that PI number, and never one that was sent to the client or approved by the MD. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { pi_id?: number };
  const pid = Number(b.pi_id);
  if (!Number.isInteger(pid)) return no("bad request");
  const { me } = await actingUser();
  if (!me || shareKeyOk(await headers())) return no("Sign in to remove a PI version.", 403);
  const p = await one<{ enquiry_id: number; pi_no: string | null; revision: number; sent: boolean; approved: boolean }>(
    "SELECT enquiry_id, pi_no, revision, (sent_on IS NOT NULL OR sent_at IS NOT NULL OR emailed_at IS NOT NULL) AS sent, (approved_at IS NOT NULL) AS approved FROM proforma_invoices WHERE id=$1", [pid]);
  if (!p) return no("That PI was not found.", 404);
  if (p.sent) return no("This version was sent to the client, so it is not removed.");
  if (p.approved) return no("The MD approved this version, so it is not removed.");
  const others = await one<{ id: number }>("SELECT id FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no IS NOT DISTINCT FROM $2 AND id<>$3 ORDER BY revision DESC, id DESC LIMIT 1", [p.enquiry_id, p.pi_no, pid]);
  if (!others) return no("This is the only version of this PI, so it is not removed.");
  await run(
    `INSERT INTO removed_pis (enquiry_id, pi_id, data, removed_by)
     SELECT pi.enquiry_id, pi.id, jsonb_build_object('pi', to_jsonb(pi), 'lines', COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.line_no) FROM pi_lines l WHERE l.pi_id=pi.id), '[]'::jsonb)), $2
     FROM proforma_invoices pi WHERE pi.id=$1`, [pid, me.id]);
  await run("DELETE FROM proforma_invoices WHERE id=$1", [pid]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'PI version removed',$3)", [p.enquiry_id, me.id, `${p.pi_no ?? ""} · ${p.revision > 0 ? `revision ${p.revision}` : "original"} (a copy is kept)`]);
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true, goto: others.id });
}
