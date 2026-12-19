// Read-only: how are POs linked to quotations today, and how many could be matched by client + value?
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("totals", JSON.stringify(await q(`SELECT count(*)::int pos, count(quote_id)::int with_quote, count(*) FILTER (WHERE quote_id IS NULL)::int no_quote,
     count(*) FILTER (WHERE quote_id IS NULL AND EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=purchase_orders.enquiry_id AND NOT x.is_test))::int no_link_but_enquiry_has_quote,
     count(*) FILTER (WHERE quote_id IS NULL AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=purchase_orders.enquiry_id AND NOT x.is_test))::int enquiry_has_no_quote FROM purchase_orders`)));
  // by client + value: PO value equals a quotation total (ex GST or with GST, +-2%) of the same client, in the 180 days before the PO
  const m = await q(`
    WITH p AS (SELECT po.id pid, po.po_no, po.po_date, po.value, po.enquiry_id, e.client_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE po.quote_id IS NULL AND po.value > 0),
    c AS (SELECT q.id qid, q.quote_no, q.quote_date, q.subtotal, q.gst_pct, q.enquiry_id qenq, e.client_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE NOT q.is_test AND q.status<>'superseded')
    SELECT p.pid, p.po_no, p.value, c.qid, c.quote_no, c.subtotal, (p.enquiry_id=c.qenq) same_enq,
           CASE WHEN abs(p.value-c.subtotal)<=GREATEST(2,c.subtotal*0.005) THEN 'ex-gst' WHEN abs(p.value-c.subtotal*(1+COALESCE(c.gst_pct,18)/100.0))<=GREATEST(2,c.subtotal*0.005) THEN 'with-gst' ELSE NULL END basis
    FROM p JOIN c ON c.client_id=p.client_id AND c.quote_date <= COALESCE(p.po_date, current_date) + 3 AND c.quote_date >= COALESCE(p.po_date, current_date) - 365`);
  const hit = m.filter((r) => r.basis);
  const byPo = new Map(); for (const r of hit) byPo.set(r.pid, [...(byPo.get(r.pid) ?? []), r]);
  console.log("POs with no quote link that match exactly one quotation by value:", [...byPo.values()].filter((a) => a.length === 1).length, "| matching several:", [...byPo.values()].filter((a) => a.length > 1).length);
  console.log("sample", [...byPo.values()].slice(0, 6).map((a) => a.map((r) => `${r.po_no} Rs${r.value} -> ${r.quote_no} (${r.basis}${r.same_enq ? ", same enquiry" : ", other enquiry"})`).join(" / ")));
  console.log("Krishnanchal POs:", await q("SELECT po.po_no, po.po_date::text d, po.value, po.quote_id, po.enquiry_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE e.client_id=373 ORDER BY po.po_date DESC LIMIT 5"));
  process.exit(0);
})();
