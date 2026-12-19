import { one, run } from "@/lib/db";
import { clearCache } from "@/lib/cache";
import { dropCompanyIndex } from "@/lib/fuzzy";
import { resolveClient } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";

/**
 * POST { enquiry, clientId } or { enquiry, name } -> the enquiry (with its files) now belongs to that company.
 * clientId = a company already in the app (a Tally client or a lead), picked from the list. name = typed: an existing company of that name is used, otherwise a new lead is made.
 * Its quotations, costing sheets, POs and PIs follow the enquiry, so the dashboard, costing sheet and quotation all show the new name.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { enquiry?: number; clientId?: number; name?: string };
    const id = Number(b.enquiry);
    const e = Number.isFinite(id) ? await one<{ id: number; client_id: number; contact_id: number | null; address_id: number | null; was: string }>("SELECT e.id, e.client_id, e.contact_id, e.address_id, c.name AS was FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [id]) : null;
    if (!e) return Response.json({ error: "Enquiry not found." }, { status: 404 });
    let to: number, created = false;
    if (b.clientId) {
      const c = await one<{ id: number }>("SELECT id FROM clients WHERE id=$1 AND NOT hidden", [Number(b.clientId)]);
      if (!c) return Response.json({ error: "That company was not found." }, { status: 404 });
      to = c.id;
    } else {
      const name = (b.name ?? "").replace(/^\s*m\/s\.?\s*/i, "").trim();
      if (name.length < 3) return Response.json({ error: "Type the company name (at least 3 letters)." }, { status: 400 });
      const r = await resolveClient(name); to = r.id; created = r.created;
    }
    if (to === e.client_id) return Response.json({ ok: true, same: true });
    // a contact or address of the old company does not belong to the new one
    await run("UPDATE enquiries SET client_id=$2, contact_id=CASE WHEN contact_id IN (SELECT id FROM contacts WHERE client_id=$2) THEN contact_id END, address_id=CASE WHEN address_id IN (SELECT id FROM client_addresses WHERE client_id=$2) THEN address_id END WHERE id=$1", [id, to]);
    await run("UPDATE documents SET client_id=$2 WHERE enquiry_id=$1", [id, to]);
    const now = await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [to]);
    await run("INSERT INTO activity (enquiry_id, action, detail, at) VALUES ($1, 'Company changed', $2, now())", [id, `${e.was} → ${now?.name ?? ""}${created ? " (new company, added as a lead)" : ""}`]);
    dropCompanyIndex(); clearCache();
    return Response.json({ ok: true, name: now?.name ?? "", created });
  } catch (err) {
    return Response.json({ error: String((err as Error).message ?? err) }, { status: 500 });
  }
}
