import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { one, run } from "@/lib/db";
import { actingUser } from "@/lib/session";
import { shareKeyOk } from "@/lib/auth";
import { NOT_BLANK_ROLL } from "@/lib/blankRoll";

export const dynamic = "force-dynamic";
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Takes one roller line off an enquiry (the x on the costing sheet). The line and its costing are first copied to removed_rolls, so it can be brought back.
 *  A line that is on a quotation, or whose costing is approved, is not removed; neither is the only line. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { enquiry_id?: number; roll_id?: number };
  const eid = Number(b.enquiry_id), rid = Number(b.roll_id);
  if (!Number.isInteger(eid) || !Number.isInteger(rid)) return no("bad request");
  const { me } = await actingUser();
  if (!me || shareKeyOk(await headers())) return no("Sign in to remove a line.", 403);
  const roll = await one<{ line_no: number; roll_type: string | null; dia: number | null; fl: number | null }>("SELECT line_no, roll_type, dia, fl FROM enquiry_rolls WHERE id=$1 AND enquiry_id=$2", [rid, eid]);
  if (!roll) return no("That roller line is not on this enquiry.", 404);
  if (await one("SELECT 1 FROM quote_lines WHERE roll_id=$1 LIMIT 1", [rid])) return no("This roller is on a quotation, so it is not removed.");
  if (await one("SELECT 1 FROM enquiry_costings WHERE roll_id=$1 AND status='approved' LIMIT 1", [rid])) return no("This roller's costing is approved. Withdraw the approval first.");
  const others = await one<{ n: number }>(`SELECT count(*)::int AS n FROM enquiry_rolls WHERE enquiry_id=$1 AND id<>$2 AND ${NOT_BLANK_ROLL()}`, [eid, rid]);
  if (!others?.n) return no("This is the only roller on the enquiry, so it is not removed.");
  await run(
    `INSERT INTO removed_rolls (enquiry_id, roll_id, data, removed_by)
     SELECT r.enquiry_id, r.id, jsonb_build_object('roll', to_jsonb(r), 'costings', COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM enquiry_costings c WHERE c.roll_id=r.id), '[]'::jsonb)), $3
     FROM enquiry_rolls r WHERE r.id=$2 AND r.enquiry_id=$1`, [eid, rid, me.id]);
  await run("DELETE FROM enquiry_rolls WHERE id=$1 AND enquiry_id=$2", [rid, eid]);
  await run("UPDATE enquiry_rolls x SET line_no=n.rn FROM (SELECT id, row_number() OVER (ORDER BY line_no, id)::int AS rn FROM enquiry_rolls WHERE enquiry_id=$1) n WHERE x.id=n.id", [eid]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Roller line removed',$3)",
    [eid, me.id, [`line ${roll.line_no}`, roll.roll_type ?? "roller", roll.dia && roll.fl ? `${roll.dia} x ${roll.fl}` : roll.fl ? `face ${roll.fl}` : ""].filter(Boolean).join(", ") + " (a copy is kept)"]);
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
