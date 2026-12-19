import { one, run } from "@/lib/db";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** POST { enquiry, sales_manager_id?, enquiry_date?, client_kind? } -> saves the sales manager and / or the day the enquiry came, on the enquiry itself; client_kind "lead" marks its company as a lead. */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { enquiry?: number; sales_manager_id?: number | null; enquiry_date?: string; client_kind?: string };
    const id = Number(b.enquiry);
    const e = Number.isFinite(id) ? await one<{ id: number }>("SELECT id FROM enquiries WHERE id=$1", [id]) : null;
    if (!e) return Response.json({ error: "Enquiry not found." }, { status: 404 });
    const said: string[] = [];
    if ("sales_manager_id" in b) {
      let name = "not assigned";
      if (b.sales_manager_id != null) {
        const m = await one<{ name: string }>("SELECT name FROM app_users WHERE id=$1 AND active", [Number(b.sales_manager_id)]);
        if (!m) return Response.json({ error: "That sales manager was not found." }, { status: 404 });
        name = m.name;
      }
      await run("UPDATE enquiries SET sales_manager_id=$2 WHERE id=$1", [id, b.sales_manager_id == null ? null : Number(b.sales_manager_id)]);
      said.push(`sales manager: ${name}`);
    }
    if (b.enquiry_date != null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.enquiry_date) || Number.isNaN(Date.parse(b.enquiry_date))) return Response.json({ error: "That date is not valid." }, { status: 400 });
      await run("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1", [id, b.enquiry_date]);
      said.push(`enquiry date: ${b.enquiry_date}`);
    }
    if (b.client_kind === "lead") {   // a Tally client marked as a lead (the same step the "Check leads" page has); making a lead a client is done by picking its Tally company
      await run("UPDATE clients SET in_tally=false, lead_checked=true WHERE id=(SELECT client_id FROM enquiries WHERE id=$1)", [id]);
      said.push("company marked as a lead");
    }
    if (said.length) await run("INSERT INTO activity (enquiry_id, action, detail, at) VALUES ($1, 'Enquiry details changed', $2, now())", [id, said.join("; ")]);
    clearCache();
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: String((err as Error).message ?? err) }, { status: 500 });
  }
}
