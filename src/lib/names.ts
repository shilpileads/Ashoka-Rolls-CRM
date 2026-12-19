import { query } from "./db";

/** The names a company can be quoted or billed under: its own name first, then its other names. */
export async function billNames(clientId: number): Promise<string[]> {
  const r = await query<{ n: string }>(
    `SELECT name AS n, 0 AS o FROM clients WHERE id=$1 UNION ALL SELECT alias, 1 FROM client_aliases WHERE client_id=$1 ORDER BY 2, 1`, [clientId]);
  return [...new Set(r.map((x) => x.n))];
}

const tidy = (s: string) => s.replace(/^\s*m\/?s\.?\s*/i, "").replace(/\s+/g, " ").trim();
const key = (s: string) => tidy(s).toLowerCase().replace(/[^a-z0-9]/g, "");

/** A company can be written many ways. Whatever name a quotation is addressed to is kept as one of the company's other names (one company, many names). */
export async function rememberName(enquiryId: number, raw: string | null | undefined): Promise<void> {
  const name = tidy(raw ?? "");
  if (name.length < 3) return;
  const c = await query<{ id: number; name: string }>("SELECT c.id, c.name FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [enquiryId]);
  if (!c[0] || key(c[0].name) === key(name)) return;
  const have = await query<{ alias: string }>("SELECT alias FROM client_aliases WHERE client_id=$1", [c[0].id]);
  if (have.some((a) => key(a.alias) === key(name))) return;
  await query("INSERT INTO client_aliases (client_id, alias) VALUES ($1,$2)", [c[0].id, name]);
}
