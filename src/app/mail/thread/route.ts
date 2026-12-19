import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

const esc = (x: unknown) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const stage = (s: string | null, st: string | null) => (st === "lost" ? "Lost" : ({ enquiry: "Enquiry", quoted: "Quotation sent", revised: "Revised quotation", po: "PO received", pi: "PI raised", invoiced: "Invoiced", paid: "Paid" } as Record<string, string>)[s ?? ""] ?? s ?? "");

/** "Open in the app" from a Gmail conversation: finds the enquiry(ies) a conversation is linked to, by its Gmail thread id (t) or its subject (s).
 *  One enquiry: goes straight to its row in the tracker. Several or none: a small page says which, with links. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const t = (u.searchParams.get("t") ?? "").trim();
  const subj = (u.searchParams.get("s") ?? "").trim().replace(/^(\s*(re|fwd?|fw|aw)\s*:\s*)+/i, "").replace(/\s+/g, " ").slice(0, 160);
  const rows = t && /^[0-9a-f]{8,}$/i.test(t)
    ? await query<{ id: number; cid: number; client: string; d: string | null; stage: string | null; status: string | null; subject: string | null; last: string }>(
        `SELECT e.id, e.client_id AS cid, c.name AS client, e.enquiry_date::text AS d, e.stage, e.status, e.subject, max(m.sent_at)::text AS last
         FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id WHERE m.thread_hex=$1 GROUP BY e.id, c.name ORDER BY max(m.sent_at) DESC LIMIT 8`, [t])
    : subj.length >= 4
      ? await query<{ id: number; cid: number; client: string; d: string | null; stage: string | null; status: string | null; subject: string | null; last: string }>(
          `SELECT e.id, e.client_id AS cid, c.name AS client, e.enquiry_date::text AS d, e.stage, e.status, e.subject, max(m.sent_at)::text AS last
           FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
           WHERE lower(regexp_replace(m.subject, '^(\\s*(re|fwd?|fw|aw)\\s*:\\s*)+', '', 'i')) LIKE lower($1) || '%' GROUP BY e.id, c.name ORDER BY max(m.sent_at) DESC LIMIT 8`, [subj.slice(0, 70)])
      : [];
  if (rows.length === 1) return NextResponse.redirect(`${u.origin}/?client=${rows[0].cid}&eq=${rows[0].id}&period=all&tally=all&m=all&t=1`);
  const body = rows.length
    ? `<p>This conversation is linked to <b>${rows.length}</b> enquiries. Pick the one you mean:</p><ul>${rows.map((r) => `<li style="margin:10px 0"><b>${esc(r.client)}</b> · ${esc(r.d ?? "")} · ${esc(stage(r.stage, r.status))}<br>${esc((r.subject ?? "").slice(0, 90))}<br><a href="/?client=${r.cid}&eq=${r.id}&period=all&tally=all&m=all&t=1">Open its row in the tracker</a> · <a href="/enquiries/${r.id}">Open the enquiry</a></li>`).join("")}</ul>`
    : `<p>This conversation is <b>not linked to any enquiry</b> in the app yet.</p><p>To record it: in Gmail put <b>0 Create enquiry</b> on it (and <b>0 Quotation</b> / <b>0 PO</b> as well if those already happened). The app does it within about 3 minutes.</p>`;
  return new NextResponse(`<!doctype html><html><head><meta charset="utf-8"><title>Which enquiry?</title></head><body style="font-family:Arial,sans-serif;max-width:640px;margin:40px auto;color:#000;font-size:15px"><h2>Ashoka Rolls: this conversation</h2><p style="color:#444">${esc(subj || t)}</p>${body}</body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
}
