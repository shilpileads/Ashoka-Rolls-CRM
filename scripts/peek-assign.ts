import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string, p: unknown[] = []) => { console.log("\n== " + t); console.table((await db.query(sql, p)).rows); };
  await q("users", `SELECT id, name, email, role FROM app_users ORDER BY id`);
  await q("companies named", `SELECT c.id, c.name, c.in_tally, c.hidden, (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) enq,
      (SELECT string_agg(DISTINCT COALESCE(u.name,'-'), ',') FROM enquiries e LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL) mgrs
     FROM clients c WHERE c.name ~* '(bilt|ballarpur|padmavati|sahota|k ?r pulp|n ?r agarwal|vtssa)' ORDER BY c.name`);
  await q("mails to/cc Manoj, by classification & direction",
    `SELECT direction, classification, count(*) FROM emails WHERE (lower(coalesce(to_addr,'')||','||coalesce(cc_addr,'')) LIKE '%manoj%') GROUP BY 1,2 ORDER BY 3 DESC`);
  await q("who sent mails that went to Manoj (top)",
    `SELECT left(from_addr,34) frm, count(*) n FROM emails WHERE lower(coalesce(to_addr,'')||','||coalesce(cc_addr,'')) LIKE '%manoj%' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`);
  await q("enquiries reachable via those mails",
    `SELECT count(DISTINCT e.id) enquiries, count(DISTINCT e.client_id) companies,
            count(DISTINCT e.id) FILTER (WHERE e.sales_manager_id IS NULL) unassigned,
            count(DISTINCT e.id) FILTER (WHERE e.sales_manager_id IS NOT NULL) already_assigned
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL
     WHERE lower(coalesce(m.to_addr,'')||','||coalesce(m.cc_addr,'')) LIKE '%manoj%'`);
  process.exit(0);
})();
