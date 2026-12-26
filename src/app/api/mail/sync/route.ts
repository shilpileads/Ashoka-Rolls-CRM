import { syncMail, mailState, waiting } from "@/lib/mailSync";
import { gmailConfigured, callsLastHour } from "@/lib/gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
  return Response.json({ connected: gmailConfigured(), ...mailState(), callsLastHour: callsLastHour(), waiting: await waiting() });
}
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { since?: string };
  const t = body.since ? Math.floor(new Date(body.since + "T00:00:00Z").getTime() / 1000) : NaN;
  return Response.json(await syncMail(Number.isFinite(t) ? { since: t } : {}));
}
