// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const cnt = async (t, col = "client_id") => { try { return (await q(`SELECT count(*)::int n FROM ${t} WHERE ${col} IN (112,113)`))[0].n; } catch (e) { return "n/a"; } };
  for (const t of ["enquiries", "quotes", "purchase_orders", "proforma_invoices", "invoices", "payments", "jobcards", "emails", "documents", "contacts"]) console.log(t, "client113:", (await q(`SELECT count(*)::int n FROM ${t} WHERE client_id=113`).catch(()=>[{n:"no client_id"}]))[0].n);
  console.log("names like:", await q("SELECT id,name,in_tally,hidden FROM clients WHERE name ~* 'kail|devi|kashipur|k\.?\s?d\.? pulp' ORDER BY id"));
  console.log("aliases:", await q("SELECT * FROM client_aliases WHERE alias ~* 'kail|devi' OR client_id=113").catch(e=>e.message));
  console.log("enq 3900:", await q("SELECT id,enquiry_date::text d,status,stage,source,left(subject,60) s FROM enquiries WHERE client_id=113"));
  console.log("invoices by name:", await q("SELECT client_id,count(*)::int n,min(invoice_date)::text a,max(invoice_date)::text b FROM invoices WHERE party_name ~* 'kailash.?i?devi|kailashidevi|kashipur' GROUP BY 1").catch(e=>"inv:"+String(e.message).slice(0,80)));
  console.log("emails mention:", await q("SELECT client_id,count(*)::int n,min(sent_at)::text a,max(sent_at)::text b FROM emails WHERE lower(from_addr||to_addr||subject) ~ 'kailashi?devi|kdpulp|kashipur' GROUP BY 1"));
  process.exit(0);
})();
