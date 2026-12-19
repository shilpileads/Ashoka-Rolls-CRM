import { cachedResearch, researchCompany } from "@/lib/companyResearch";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** GET ?m=<mail id>[&cached=1][&fresh=1] -> what the web says about the sender's company (made once, then remembered). */
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const m = u.searchParams.get("m");
    if (!m) return Response.json({ error: "No mail given." }, { status: 400 });
    if (u.searchParams.get("cached") === "1") return Response.json({ research: await cachedResearch(m) });
    return Response.json({ research: await researchCompany(m, u.searchParams.get("fresh") === "1") });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
