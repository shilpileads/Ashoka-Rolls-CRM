import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The people the quotation desk offers as sales manager: every active sales user of the app, with his phone, so a person added to the app shows here too. */
export async function GET() {
  const r = await query<{ name: string; phone: string | null }>("SELECT name, phone FROM app_users WHERE active AND role='sales' ORDER BY name").catch(() => []);
  return Response.json({ people: r.map((x) => x.name), team: r.map((x) => ({ name: x.name, phone: x.phone ?? "" })) });
}
