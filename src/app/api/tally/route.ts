import { saveTallyCfg, tallyCfg, tallyCompanies, tallyVoucherCounts, TALLY_UNITS } from "@/lib/tallyLive";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function GET() {
  return Response.json({ units: TALLY_UNITS, cfg: await tallyCfg() });
}

/** POST { unit, url, company, action: "save" | "test" | "preview" } */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { unit?: string; url?: string; company?: string; action?: string };
  try {
    if (!b.unit) return Response.json({ error: "No unit." }, { status: 400 });
    await saveTallyCfg(b.unit, b.url ?? "", b.company ?? "");
    if (b.action === "save") return Response.json({ ok: true });
    const cfg = (await tallyCfg())[b.unit];
    if (!cfg.url) return Response.json({ error: "Type the address of that PC first (for example 192.168.1.25:9000)." }, { status: 400 });
    if (b.action === "test") return Response.json({ companies: await tallyCompanies(cfg.url) });
    const to = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    return Response.json({ from, to, counts: await tallyVoucherCounts(cfg.url, cfg.company, from, to) });
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    return Response.json({ error: /fetch failed|timeout|aborted/i.test(msg) ? "Could not reach Tally at that address. Check the PC is on, Tally is open, the address and port are right, and Tally's XML server is switched on." : msg }, { status: 502 });
  }
}
