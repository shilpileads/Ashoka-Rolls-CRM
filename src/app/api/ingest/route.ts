import fs from "node:fs";
import path from "node:path";
import { ingestStatus, MAIL_DIR, readStatusFile, startIngest, stopIngest } from "@/lib/ingest/run";
import { forgetFile } from "@/lib/ingest/forget";

export const dynamic = "force-dynamic";

function files() {
  if (!fs.existsSync(MAIL_DIR)) return [];
  return fs.readdirSync(MAIL_DIR).filter((f) => /\.mbox$/i.test(f)).map((f) => ({ name: f, mb: Math.round(fs.statSync(path.join(MAIL_DIR, f)).size / 1048576) }));
}

export async function GET() {
  // a read started from the terminal (separate process) reports through a status file
  const live = ingestStatus();
  const file = readStatusFile();
  const external = !live.running && file && file.running && Date.now() - file.writtenAt < 60_000;
  return Response.json({ status: external ? file : live, files: files(), dir: MAIL_DIR, external: !!external });
}

export async function POST(req: Request) {
  const body = (await req.json()) as { file?: string; mailbox?: string; stop?: boolean; forget?: boolean; business?: boolean };
  if (body.stop) { stopIngest(); return Response.json({ ok: true }); }
  if (body.forget && body.file) {
    if (ingestStatus().running) return Response.json({ error: "Stop the running read first" }, { status: 409 });
    await forgetFile(body.file);
    return Response.json({ ok: true });
  }
  if (!body.file || !/^[\w .()-]+\.mbox$/i.test(body.file)) return Response.json({ error: "Pick an .mbox file from the data/mail folder" }, { status: 400 });
  try {
    await startIngest(path.join(MAIL_DIR, body.file), (body.mailbox ?? "marketing").replace(/[^a-z0-9._-]/gi, ""), { business: body.business === true });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
