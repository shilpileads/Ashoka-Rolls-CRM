import fs from "fs";
import path from "path";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { ATT_DIR } from "@/lib/files";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

/** The "+" next to Files/drawing in the tracker: saves the chosen files and attaches them to that enquiry. */
export async function POST(req: Request) {
  const f = await req.formData();
  const id = parseInt(String(f.get("enquiry_id") ?? ""), 10);
  const e = Number.isFinite(id) ? await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [id]) : undefined;
  if (!e) return NextResponse.json({ error: "enquiry not found" }, { status: 404 });
  const files = f.getAll("files").filter((x): x is File => typeof x !== "string" && x.size > 0);
  if (!files.length) return NextResponse.json({ error: "no file" }, { status: 400 });
  const dir = path.join(ATT_DIR, "manual", new Date().toISOString().slice(0, 7));
  fs.mkdirSync(dir, { recursive: true });
  const added: string[] = [];
  for (const file of files.slice(0, 20)) {
    if (file.size > 30 * 1024 * 1024) continue; // too large: skipped
    const clean = file.name.replace(/[^\w.\- ()]+/g, "_").slice(0, 120) || "file";
    const dest = path.join(dir, `${crypto.randomBytes(4).toString("hex")}_${clean}`);
    fs.writeFileSync(dest, Buffer.from(await file.arrayBuffer()));
    const asked = String(f.get("kind") ?? "");   // the box on the transaction says what the file is; the "+" in the tracker does not, so it is guessed from the file type
    const kind = ["drawing", "enquiry", "quote", "po", "challan", "pi", "invoice", "other"].includes(asked) ? asked : /\.(pdf|dwg|dxf|png|jpe?g|tiff?)$/i.test(clean) ? "drawing" : "enquiry";
    await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,$3,$4,$5)", [id, e.client_id, kind, clean, "file:///" + dest.replace(/\\/g, "/")]);
    added.push(clean);
  }
  if (added.length) await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Files added',$2)", [id, added.join(", ").slice(0, 160)]);
  clearCache();
  return NextResponse.json({ ok: true, added });
}
