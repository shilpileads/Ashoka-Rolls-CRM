// Reads any document (PDF, photo, scan, Word, Excel, text) the way a person would, whatever its layout, and returns the asked fields as JSON.
// Used for uploaded PIs and POs. The pattern readers stay as the backup when the AI cannot be reached.

const MODEL = () => process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";

/** null when it cannot read (no key, no credit, too large, unreadable answer); the reason is returned in `why`. */
export async function readDocJson<T>(name: string, buf: Buffer, text: string, prompt: string): Promise<{ data: T | null; why: string }> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { data: null, why: "the AI reader is not set up" };
  const head = buf.subarray(0, 4).toString("latin1");
  const kind = head === "%PDF" ? "pdf" : buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf[0] === 0xff && buf[1] === 0xd8 ? "jpeg" : head === "RIFF" ? "webp" : null;
  let block: Record<string, unknown> | null = null;
  if (kind === "pdf" && buf.length <= 20 * 1024 * 1024) block = { type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } };
  else if (kind && kind !== "pdf") {
    let bytes = buf, media = kind as string;
    if (buf.length > 4.5 * 1024 * 1024) {
      try { const sharp = (await import("sharp")).default; bytes = await sharp(buf).rotate().resize({ width: 3500, height: 3500, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(); media = "jpeg"; } catch { /* the original goes */ }
    }
    block = { type: "image", source: { type: "base64", media_type: `image/${media}`, data: bytes.toString("base64") } };
  } else if (text.trim().length >= 20) block = { type: "text", text: `DOCUMENT "${name}":\n${text.slice(0, 60000)}` };
  if (!block) return { data: null, why: "this kind of file cannot be read" };

  let why = "the AI reader did not answer";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL(), max_tokens: 6000, messages: [{ role: "user", content: [block, { type: "text", text: prompt }] }] }),
        signal: AbortSignal.timeout(100_000),
      });
      if (!r.ok) {
        const body = await r.text().catch(() => "");
        why = /credit balance/i.test(body) ? "the Anthropic credit is too low" : `the AI reader refused (${r.status})`;
        if (r.status < 500 && r.status !== 429) break;
        continue;
      }
      const j = (await r.json()) as { content?: { type: string; text?: string }[] };
      const out = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      const a = out.indexOf("{"), b = out.lastIndexOf("}");
      if (a >= 0 && b > a) return { data: JSON.parse(out.slice(a, b + 1)) as T, why: "" };
      why = "the AI answer could not be understood";
    } catch { why = "the AI reader could not be reached"; }
  }
  return { data: null, why };
}

/** Small helpers for what comes back: text, number, date. */
export const str = (v: unknown, n = 600) => (v == null ? "" : String(v).replace(/[ \t]+/g, " ").trim().slice(0, n)).replace(/^(null|n\/a|none)$/i, "");
export const numOf = (v: unknown): number | null => { if (v == null || v === "") return null; const x = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.\-]/g, "")); return Number.isFinite(x) ? x : null; };
export const isoOf = (v: unknown) => (/^20\d{2}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : "");

/** Do the lines add up to the stated figures? Returns plain warnings for the person to check. */
export function checkTotals(lines: { qty: number; rate: number }[], basic: number | null, grand: number | null, gstPct: number | null): string[] {
  const out: string[] = [];
  const sum = lines.reduce((a, l) => a + (l.qty || 0) * (l.rate || 0), 0);
  const rs = (v: number) => "Rs " + Math.round(v).toLocaleString("en-IN");
  if (!lines.length) out.push("No order lines were read: add them or check the file.");
  else if (basic && Math.abs(sum - basic) > Math.max(2, basic * 0.005)) out.push(`The lines add up to ${rs(sum)}, but the total before GST reads ${rs(basic)}. Check the lines.`);
  if (grand && sum && gstPct != null && Math.abs(sum * (1 + gstPct / 100) - grand) > Math.max(5, grand * 0.01)) out.push(`Lines plus ${gstPct}% GST come to ${rs(sum * (1 + gstPct / 100))}, but the grand total reads ${rs(grand)}. Check (there may be other charges).`);
  return out;
}
