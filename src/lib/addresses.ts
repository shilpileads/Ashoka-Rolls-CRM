import { one, query, run } from "./db";

export interface Addr { id: number; address: string | null; city: string | null; state: string | null; gst_no: string | null }

const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Every address we hold for a company: those saved on it, plus the single address on its record (id 0) when that is not already one of them. */
export async function listAddresses(clientId: number): Promise<Addr[]> {
  const rows = await query<Addr>("SELECT id, address, city, state, gst_no FROM client_addresses WHERE client_id=$1 ORDER BY id", [clientId]);
  const c = await one<{ address: string | null; city: string | null; state: string | null; gst_no: string | null }>("SELECT address, city, state, gst_no FROM clients WHERE id=$1", [clientId]);
  const legacy: Addr[] = c && (tidy(c.address) || tidy(c.city)) ? [{ id: 0, ...c, address: tidy(c.address) || null, city: tidy(c.city) || null, state: tidy(c.state) || null }] : [];
  const same = (a: Addr, b: Addr) => norm(a.address) === norm(b.address) && norm(a.city) === norm(b.city);
  return [...legacy.filter((l) => !rows.some((r) => same(r, l))), ...rows];
}

/** Saves a new address on the company (unless it is already there) and returns its id. */
export async function addAddress(clientId: number, address: string | null, city: string | null, state: string | null): Promise<number | null> {
  if (!address && !city) return null;
  const have = await listAddresses(clientId);
  const hit = have.find((a) => norm(a.address) === norm(address) && norm(a.city) === norm(city));
  if (hit) return hit.id || null;
  const r = await one<{ id: number }>("INSERT INTO client_addresses (client_id, address, city, state) VALUES ($1,$2,$3,$4) RETURNING id", [clientId, address, city, state]);
  // a company with no address on its record gets this one there too, so older screens show it
  await run("UPDATE clients SET address=COALESCE(NULLIF(address,''),$2), city=COALESCE(NULLIF(city,''),$3), state=COALESCE(NULLIF(state,''),$4) WHERE id=$1", [clientId, address, city, state]);
  return r!.id;
}

/** Tidy text out of Tally and old imports: line breaks and stray commas collapsed. */
export const tidy = (x: string | null | undefined) => (x ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").replace(/\s*,(\s*,)+/g, ",").replace(/^[\s,]+|[\s,]+$/g, "");
export const addrLabel = (a: Pick<Addr, "address" | "city" | "state">) => [tidy(a.address), tidy(a.city), tidy(a.state)].filter(Boolean).join(", ");
/** How the town prints under the company name on a quotation: "Saharanpur – (U.P)". */
export const placeOf = (a: Pick<Addr, "city" | "state"> | null | undefined) => (a?.city ? `${a.city}${a.state ? ` – (${a.state})` : ""}` : null);
