import { one, query } from "@/lib/db";
import { findClient } from "@/lib/clientMatch";
import { listAddresses } from "@/lib/addresses";
import { addressHints } from "@/lib/addressHints";

export const dynamic = "force-dynamic";

/** GET ?name=<company> -> the company it means (exact name, other name, or a close match) and the people already recorded for it. */
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get("name")?.trim() ?? "";
  if (name.length < 3) return Response.json({ info: null, people: [] });
  const hit = await findClient(name, null);
  if (!hit) return Response.json({ info: null, people: [] });
  const info = await one<{ id: number; name: string; in_tally: boolean; tally_name: string | null }>("SELECT id, name, in_tally, tally_name FROM clients WHERE id=$1", [hit.id]);
  const rows = await query<{ id: number; name: string | null; designation: string | null; email: string | null; phone: string | null }>(
    "SELECT id, name, designation, email, phone FROM contacts WHERE client_id=$1 ORDER BY is_primary DESC, (name IS NULL), name LIMIT 200", [hit.id]);
  return Response.json({ info: info ?? null, people: rows, addresses: await listAddresses(hit.id), hints: await addressHints(hit.id) });
}
