import { one, query, run } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * The quotation desk's workflow buttons, on the quotation saved in the app:
 * md = send to the MD for approval (opens WhatsApp), approve = MD said OK, mgr = give to the sales manager (opens WhatsApp).
 */
const digits = (p: string | null | undefined) => (p ?? "").replace(/[^\d]/g, "");
const wa = (phone: string | null | undefined, text: string) => {
  const d = digits(phone);
  const full = d.length === 10 ? "91" + d : d;
  return full ? `https://wa.me/${full}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
};

export async function POST(req: Request) {
  try {
    const { quoteId, action } = (await req.json()) as { quoteId: number; action: "md" | "approve" | "mgr" | "send" };
    const id = Number(quoteId);
    if (!Number.isFinite(id)) return Response.json({ error: "no quotation yet: add a price first" }, { status: 400 });
    const q = await one<{ quote_no: string; status: string; enquiry_id: number; client: string; mgr_id: number | null; subtotal: number }>(
      `SELECT q.quote_no, q.status, q.enquiry_id, c.name AS client, e.sales_manager_id AS mgr_id, q.subtotal::float8 AS subtotal
       FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.id=$1`, [id]);
    if (!q) return Response.json({ error: "quotation not found" }, { status: 404 });
    const lines = await query<{ description: string; qty: number; unit_price: number }>("SELECT description, qty::float8 AS qty, unit_price::float8 AS unit_price FROM quote_lines WHERE quote_id=$1 ORDER BY line_no", [id]);
    const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
    const summary = lines.slice(0, 4).map((l, i) => `${i + 1}. ${l.description.split("\n")[0]} - Rs ${inr(l.unit_price)} each${l.qty > 1 ? ` x ${l.qty}` : ""}`).join("\n") + (lines.length > 4 ? `\n(+${lines.length - 4} more)` : "");
    const md = await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
    const log = (a: string) => run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [q.enquiry_id, a, q.quote_no]);

    if (action === "md") {
      await run("UPDATE quotes SET md_shared_at=now(), status=CASE WHEN status='draft' THEN 'pending_approval' ELSE status END WHERE id=$1", [id]);
      await log(`Quotation sent to ${md?.name ?? "MD"} for approval`);
      const status = (await one<{ status: string }>("SELECT status FROM quotes WHERE id=$1", [id]))!.status;
      return Response.json({ ok: true, status, wa: wa(md?.phone, `${q.quote_no} - ${q.client}\n${summary}\nPlease check and approve.`), note: md?.phone ? `Opened WhatsApp to ${md.name}.` : `${md?.name ?? "The MD"} has no WhatsApp number saved: pick the chat yourself.` });
    }
    if (action === "approve") {
      await run("UPDATE quotes SET status=CASE WHEN status IN ('draft','pending_approval','changes_requested') THEN 'approved' ELSE status END, approved_by=$2, approved_at=COALESCE(approved_at, now()), md_ok_via='whatsapp', approval_note='Approved on WhatsApp' WHERE id=$1 AND status NOT IN ('superseded','rejected')", [id, md?.id ?? null]);
      await log(`Quotation approved by ${md?.name ?? "MD"}`);
      const status = (await one<{ status: string }>("SELECT status FROM quotes WHERE id=$1", [id]))!.status;
      return Response.json({ ok: true, status, note: `Marked approved by ${md?.name ?? "the MD"}.` });
    }
    if (action === "mgr") {
      const mgr = q.mgr_id ? await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE id=$1", [q.mgr_id]) : null;
      await run("UPDATE quotes SET mgr_shared_at=now() WHERE id=$1", [id]);
      // once the MD has approved it, giving it to the sales manager is the hand-over
      await run("UPDATE quotes SET status='with_manager', handed_at=now(), handed_to=$2, handed_via='whatsapp' WHERE id=$1 AND status IN ('approved','with_manager')", [id, mgr?.id ?? null]);
      await log(`Quotation given to ${mgr?.name ?? "sales manager"} (whatsapp)`);
      const status = (await one<{ status: string }>("SELECT status FROM quotes WHERE id=$1", [id]))!.status;
      return Response.json({ ok: true, status, wa: wa(mgr?.phone, `${q.quote_no} - ${q.client}\n${summary}\nPlease check and send to the client.`), note: mgr ? (mgr.phone ? `Opened WhatsApp to ${mgr.name}.` : `${mgr.name} has no WhatsApp number saved: pick the chat yourself.`) : "No sales manager is set on this enquiry: pick the chat yourself." });
    }
    if (action === "send") {
      await run("UPDATE quotes SET status='sent', sent_at=COALESCE(sent_at, now()), sent_via=COALESCE(sent_via,'manual') WHERE id=$1", [id]);
      await run("UPDATE enquiries SET stage='quoted' WHERE id=$1 AND stage='enquiry'", [q.enquiry_id]);
      await log("Quotation marked sent to the client");
      return Response.json({ ok: true, status: "sent", note: "Marked as sent to the client." });
    }
    return Response.json({ error: "unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
