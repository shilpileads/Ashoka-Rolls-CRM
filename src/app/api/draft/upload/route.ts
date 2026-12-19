import fs from "node:fs";
import path from "node:path";
import { ATT_DIR, docHref } from "@/lib/files";

export const dynamic = "force-dynamic";

/** POST multipart "files": keeps drawings and papers for an enquiry that is still being typed. Nothing is attached to an enquiry until it is saved. */
export async function POST(req: Request) {
  const form = await req.formData();
  const out: { name: string; path: string; href: string | null }[] = [];
  const month = new Date().toISOString().slice(0, 7);
  const dir = path.join(ATT_DIR, "drafts", month);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of form.getAll("files")) {
    if (!(f instanceof File) || !f.size) continue;
    if (f.size > 40 * 1024 * 1024) return Response.json({ error: `${f.name} is over 40 MB.` }, { status: 400 });
    const safe = f.name.replace(/[^A-Za-z0-9._ \-()]+/g, "_").slice(-120);
    const p = path.join(dir, `${Date.now().toString(36)}_${safe}`);
    fs.writeFileSync(p, Buffer.from(await f.arrayBuffer()));
    out.push({ name: f.name, path: p, href: docHref(p) });
  }
  return Response.json({ files: out });
}
