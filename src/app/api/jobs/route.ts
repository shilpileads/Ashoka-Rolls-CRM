import { anyJobRunning, jobStates, startJob } from "@/lib/jobs";
import { runFullSync } from "@/lib/pipeline";
import { auditEnquiries } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ jobs: jobStates() });
}

/** POST { name: "full-sync" } starts the whole sorting and matching run in the background. */
export async function POST(req: Request) {
  const { name } = (await req.json().catch(() => ({}))) as { name?: string };
  if (name !== "full-sync" && name !== "audit") return Response.json({ error: "Unknown job" }, { status: 400 });
  if (anyJobRunning()) return Response.json({ error: "A job is already running" }, { status: 409 });
  return Response.json({ started: name === "audit" ? startJob("audit", auditEnquiries) : startJob("full-sync", runFullSync) });
}
