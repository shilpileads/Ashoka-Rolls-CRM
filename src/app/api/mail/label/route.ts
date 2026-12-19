import { labelBatch, labelStatus, startTrial, STAGES } from "@/lib/mailLabels";
import { readBatch } from "@/lib/mailRead";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** GET ?all=1: how many mail threads carry their chips and how many are waiting. POST { max, all }: puts the chips on that many more threads (newest first). POST { trial: n }: the new chip order on the newest n company threads only. */
export async function GET(req: Request) {
  const all = new URL(req.url).searchParams.get("all") === "1";
  return Response.json({ ...(await labelStatus(all)), stages: Object.values(STAGES) });
}
export async function POST(req: Request) {
  const { max, all, onlyTagged, trial, read, days } = (await req.json().catch(() => ({}))) as { max?: number; all?: boolean; onlyTagged?: boolean; trial?: number; read?: number; days?: number };
  if (read) return Response.json(await readBatch(Math.min(Math.max(Number(read) || 40, 1), 100), Math.min(Math.max(Number(days) || 60, 1), 4000)));
  if (trial) {
    const t = await startTrial(Math.min(Math.max(Number(trial) || 2, 1), 5));
    const res = await labelBatch(10, { only: t.threads });
    return Response.json({ trial: t, result: res });
  }
  return Response.json(await labelBatch(Math.min(Math.max(Number(max) || 150, 1), 700), { all: !!all, onlyTagged: !!onlyTagged }));
}
