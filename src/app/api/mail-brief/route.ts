import { mailBrief, cachedBrief } from "@/lib/mailBrief";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** GET ?m=<mail id>[&fresh=1] -> the briefing for that mail (made once, then remembered). */
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const m = u.searchParams.get("m");
    if (!m) return Response.json({ error: "No mail given." }, { status: 400 });
    if (u.searchParams.get("cached") === "1") return Response.json({ brief: await cachedBrief(m) });
    const brief = await mailBrief(m, u.searchParams.get("fresh") === "1");
    if (!brief) return Response.json({ error: "Could not make a briefing for this mail." }, { status: 404 });
    return Response.json({ brief });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
