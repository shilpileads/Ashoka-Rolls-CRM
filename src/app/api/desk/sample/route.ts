import fs from "node:fs";
import path from "node:path";
import { ATT_DIR } from "@/lib/files";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

/** The quotation desk's AI reader: text plus optional images (base64) in, the model's text out. */
export async function POST(req: Request) {
  try {
    const key = process.env.ANTHROPIC_API_KEY?.trim();
    if (!key) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { input, images = [], files = [] } = (await req.json()) as { input: string | { role: string; content: string }[]; images?: { type: string; data: string }[]; files?: string[] };
    const msgs = typeof input === "string" ? [{ role: "user", content: input }] : input;
    const last = msgs[msgs.length - 1];
    const content: unknown[] = images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.type || "image/png", data: im.data } }));
    // drawings kept on the server (a saved enquiry): only files inside the attachments folder are read
    const root = path.resolve(ATT_DIR).toLowerCase();
    for (const f of (files ?? []).slice(0, 4)) {
      try {
        const full = path.resolve(String(f));
        if (!full.toLowerCase().startsWith(root) || !fs.existsSync(full) || fs.statSync(full).size > 20 * 1024 * 1024) continue;
        const ext = path.extname(full).toLowerCase(), data = fs.readFileSync(full).toString("base64");
        if (ext === ".pdf") content.unshift({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
        else if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) content.unshift({ type: "image", source: { type: "base64", media_type: ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg", data } });
      } catch { /* a file that cannot be read is left out */ }
    }
    content.push({ type: "text", text: String(last.content) });
    const body = { model: MODEL, max_tokens: 8000, messages: [...msgs.slice(0, -1), { role: "user", content }] };
    const call = () => fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(110000) });
    // the connection to the AI service now and then drops (or the service is busy): a quick failure is tried again, up to three times
    let r: Response | null = null, lastErr = "";
    for (let a = 0; a < 3 && !r; a++) {
      try { const x = await call(); if (x.ok || ![429, 500, 502, 503, 529].includes(x.status) || a === 2) r = x; else lastErr = `answered ${x.status}`; }
      catch (e) { lastErr = e instanceof Error ? e.message : "connection failed"; if (/timeout|abort/i.test(lastErr)) break; }
      if (!r) await new Promise((res) => setTimeout(res, 700 * (a + 1)));
    }
    if (!r) return Response.json({ error: `Could not reach the AI service (${lastErr}). Try again in a moment.` }, { status: 502 });
    if (!r.ok) {
      const why = await r.text().catch(() => "");
      return Response.json({ error: /credit balance is too low/i.test(why) ? "The AI credit has run out: fill the fields by hand until credit is bought." : `The AI service answered ${r.status}.` }, { status: 502 });
    }
    const j = (await r.json()) as { content?: { text?: string }[]; stop_reason?: string };
    return Response.json({ text: (j.content ?? []).map((c) => c.text ?? "").join(""), truncated: j.stop_reason === "max_tokens" });
  } catch (e) { return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 }); }
}
