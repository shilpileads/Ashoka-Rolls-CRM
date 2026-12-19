// Everything the company folder shows about the company itself: who it is, who deals with it, where it is, who to call, and the key numbers.
import { one, query } from "./db";
import { listAddresses, type Addr } from "./addresses";
import { clientActiveSql } from "./activity";

export interface Contact { name: string | null; designation: string | null; email: string | null; phone: string | null; email2: string | null; phone2: string | null }
export interface Kpis { billed: number; ninv: number; due: number; last_po: string | null; po_no: string | null; po_value: number | null; last_enq: string | null; nenq: number; nopen: number; npending: number }
export interface Profile {
  id: number; name: string; aka: string; aliases: string[]; client: boolean; active: boolean | null; industry: string | null; market: string | null; gst_no: string | null; notes: string | null; party_code: string | null; state: string | null; city: string | null; address: string | null; served_from: string | null;
  manager_id: number | null; second_id: number | null; mgrMix: Record<string, number>; mgrTotal: number;
  addresses: Addr[]; contacts: Contact[]; kpis: Kpis;
}

export async function companyProfile(id: number): Promise<Profile | null> {
  const c = await one<{ id: number; name: string; aka: string | null; in_tally: boolean; tally_name: string | null; industry: string | null; market_type: string | null; gst_no: string | null; notes: string | null; party_code: string | null; state: string | null; city: string | null; address: string | null; serviced_from: string | null; sales_manager_id: number | null; second_manager_id: number | null }>(
    "SELECT id, name, aka, in_tally, tally_name, industry, market_type, gst_no, notes, party_code, state, city, address, serviced_from, sales_manager_id, second_manager_id FROM clients WHERE id=$1", [id]);
  if (!c) return null;
  const [active, aliases, contacts, addresses, mgrRows, k] = await Promise.all([
    c.in_tally ? one<{ a: boolean }>(`SELECT ${clientActiveSql("c")} AS a FROM clients c WHERE c.id=$1`, [id]) : Promise.resolve(null),
    query<{ alias: string }>("SELECT alias FROM client_aliases WHERE client_id=$1 ORDER BY alias", [id]),
    query<Contact>("SELECT name, designation, email, phone, email2, phone2 FROM contacts WHERE client_id=$1 AND COALESCE(email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)' ORDER BY is_primary DESC, (name IS NULL), name", [id]),
    listAddresses(id),
    query<{ mid: number | null }>("SELECT sales_manager_id AS mid FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL", [id]),
    one<Kpis>(
      `SELECT
         (SELECT COALESCE(sum(i.amount),0)::float8 FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS billed,
         (SELECT count(*)::int FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS ninv,
         (SELECT COALESCE(sum(i.open_amount),0)::float8 FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS due,
         (SELECT o.po_date::text FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL ORDER BY o.po_date DESC NULLS LAST, o.id DESC LIMIT 1) AS last_po,
         (SELECT o.po_no FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL ORDER BY o.po_date DESC NULLS LAST, o.id DESC LIMIT 1) AS po_no,
         (SELECT o.value::float8 FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL ORDER BY o.po_date DESC NULLS LAST, o.id DESC LIMIT 1) AS po_value,
         (SELECT max(e.enquiry_date)::text FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND e.source NOT IN ('Tally','Invoice (Credflow)')) AS last_enq,
         (SELECT count(*)::int FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL) AS nenq,
         (SELECT count(*)::int FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND e.status='open' AND e.stage IN ('enquiry','quoted','revised','po','pi')) AS nopen,
         (SELECT count(*)::int FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND e.status='open' AND e.stage='enquiry'
            AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AND NOT EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id)) AS npending`, [id]),
  ]);
  const mix: Record<string, number> = {};
  for (const r of mgrRows) { const key = r.mid === null ? "none" : String(r.mid); mix[key] = (mix[key] ?? 0) + 1; }
  const own = c.name.trim().toLowerCase();
  const names = [...new Set([...aliases.map((a) => a.alias), c.in_tally && c.tally_name ? c.tally_name : null].filter((x): x is string => !!x && x.trim().toLowerCase() !== own))];
  return {
    id: c.id, name: c.name, aka: c.aka ?? "", aliases: names, client: c.in_tally, active: active ? active.a : null, industry: c.industry, market: c.market_type, gst_no: c.gst_no, notes: c.notes, party_code: c.party_code, state: c.state, city: c.city, address: c.address, served_from: c.serviced_from,
    manager_id: c.sales_manager_id, second_id: c.second_manager_id, mgrMix: mix, mgrTotal: mgrRows.length, addresses, contacts, kpis: k!,
  };
}
