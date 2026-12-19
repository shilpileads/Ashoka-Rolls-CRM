// The money numbers for the MD: what Tally says has happened (invoices, receipts, who owes what) and what only the app knows (advances against proformas).
import { query } from "./db";
import { cached } from "./cache";

export interface MoneyDash {
  asOf: { bills: string | null; invoices: string | null; receipts: string | null };
  invoiced: { month: { n: number; v: number }; fy: { n: number; v: number } };
  collected: { month: { n: number; v: number }; fy: { n: number; v: number } };
  fyLabel: string; monthLabel: string;
  outstanding: { total: number; bills: number; byUnit: { unit: string; v: number }[]; ageing: { l: string; v: number; n: number }[] };
  debtors: { key: string; name: string; client_id: number | null; v: number; days: number; bills: number }[];
  orderBook: { n: number; v: number };
  quoted30: { n: number; v: number };
  po30: { n: number; v: number };
  advances: { n: number; v: number; pis: number; pisWith: number };
}

const AGE = [
  { l: "Not due yet", lo: -100000, hi: 0 }, { l: "1–30 days late", lo: 1, hi: 30 }, { l: "31–60", lo: 31, hi: 60 },
  { l: "61–90", lo: 61, hi: 90 }, { l: "91–180", lo: 91, hi: 180 }, { l: "Over 180", lo: 181, hi: 100000 },
];

async function _money(): Promise<MoneyDash> {
  const now = new Date();
  const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const fy = `${fyStartYear}-04-01`, mo = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  // one row per invoice number (the same invoice can arrive from Tally and from a PDF): the Tally one wins
  const inv = (from: string) => query<{ n: number; v: number }>(
    `SELECT count(*)::int AS n, COALESCE(sum(a),0)::float8 AS v FROM (SELECT DISTINCT ON (COALESCE(invoice_no, id::text)) amount AS a FROM invoices
       WHERE invoice_date >= $1::date AND invoice_date <= current_date ORDER BY COALESCE(invoice_no, id::text), (tally_guid IS NOT NULL) DESC) x`, [from]);
  const pay = (from: string) => query<{ n: number; v: number }>(
    "SELECT count(*)::int AS n, COALESCE(sum(amount),0)::float8 AS v FROM payments WHERE paid_on >= $1::date AND paid_on <= current_date", [from]);
  const [[im], [iy], [pm], [py]] = await Promise.all([inv(mo), inv(fy), pay(mo), pay(fy)]);

  const bills = await query<{ unit: string; v: number; n: number; lo: number | null }>(
    "SELECT unit, sum(pending)::float8 AS v, count(*)::int AS n, NULL::int AS lo FROM tally_bills GROUP BY unit ORDER BY 2 DESC");
  const ageRows = await query<{ overdue_days: number | null; v: number }>("SELECT overdue_days, pending::float8 AS v FROM tally_bills");
  const ageing = AGE.map((a) => {
    const x = ageRows.filter((r) => (r.overdue_days ?? 0) >= a.lo && (r.overdue_days ?? 0) <= a.hi);
    return { l: a.l, v: x.reduce((t, r) => t + r.v, 0), n: x.length };
  });
  const debtors = await query<MoneyDash["debtors"][number]>(
    `SELECT COALESCE(b.client_id::text, b.party) AS key, COALESCE(c.name, b.party) AS name, b.client_id, sum(b.pending)::float8 AS v,
            COALESCE(max(b.overdue_days),0)::int AS days, count(*)::int AS bills
     FROM tally_bills b LEFT JOIN clients c ON c.id=b.client_id GROUP BY 1,2,3 ORDER BY v DESC LIMIT 10`);
  const [ob] = await query<{ n: number; v: number }>(
    `SELECT count(*)::int AS n, COALESCE(sum(p.value),0)::float8 AS v FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id
     WHERE e.duplicate_of IS NULL AND p.value > 0 AND p.po_date >= current_date - 180 AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)`);
  const [q30] = await query<{ n: number; v: number }>(
    `SELECT count(*)::int AS n, COALESCE(sum((SELECT sum(l.qty*l.unit_price) FROM quote_lines l WHERE l.quote_id=q.id)),0)::float8 AS v
     FROM quotes q WHERE NOT q.is_test AND q.quote_date >= current_date - 30`);
  const [p30] = await query<{ n: number; v: number }>("SELECT count(*)::int AS n, COALESCE(sum(value),0)::float8 AS v FROM purchase_orders WHERE po_date >= current_date - 30");
  const [adv] = await query<{ n: number; v: number; pis: number; withadv: number }>(
    `SELECT count(*) FILTER (WHERE advance_received > 0 AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=p.enquiry_id))::int AS n,
            COALESCE(sum(advance_received) FILTER (WHERE advance_received > 0 AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=p.enquiry_id)),0)::float8 AS v,
            count(*)::int AS pis, count(*) FILTER (WHERE advance_received > 0)::int AS withadv FROM proforma_invoices p`);
  const [fresh] = await query<{ bills: string | null; inv: string | null; rec: string | null }>(
    `SELECT (SELECT max(as_of)::text FROM tally_bills) AS bills, (SELECT max(invoice_date)::text FROM invoices WHERE tally_guid IS NOT NULL) AS inv,
            (SELECT max(paid_on)::text FROM payments WHERE tally_guid IS NOT NULL) AS rec`);
  return {
    asOf: { bills: fresh?.bills ?? null, invoices: fresh?.inv ?? null, receipts: fresh?.rec ?? null },
    invoiced: { month: im, fy: iy }, collected: { month: pm, fy: py },
    fyLabel: `FY ${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, "0")}`, monthLabel: now.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    outstanding: { total: bills.reduce((t, b) => t + b.v, 0), bills: bills.reduce((t, b) => t + b.n, 0), byUnit: bills.map((b) => ({ unit: b.unit, v: b.v })), ageing },
    debtors, orderBook: ob, quoted30: q30, po30: p30,
    advances: { n: adv?.n ?? 0, v: adv?.v ?? 0, pis: adv?.pis ?? 0, pisWith: adv?.withadv ?? 0 },
  };
}

export const moneyDash = () => cached("moneyDash", 300_000, _money);
