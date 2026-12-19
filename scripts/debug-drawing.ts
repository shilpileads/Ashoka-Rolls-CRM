import fs from "node:fs";
import path from "node:path";
import { safeAttachmentPath } from "../src/lib/files";
(async () => {
  const key = (fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8").match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1] ?? "").trim();
  const model = "claude-sonnet-5-5";
  const file = safeAttachmentPath(process.argv[2])!;
  const data = fs.readFileSync(file).toString("base64");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 4000, messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data } }, { type: "text", text: 'Reply with ONE JSON object only: {"rolls":[{"roller_type":..,"quantity":..,"dia":..,"fl":..,"oal":..}],"notes":".."}. One entry per roll shown on the sheet. Sizes in mm, numbers only; null if not shown.' }] }] }),
  });
  const j = await r.json() as { stop_reason?: string; content?: { type: string; text?: string }[]; usage?: unknown; error?: unknown };
  console.log("status", r.status, "stop:", j.stop_reason, "usage:", JSON.stringify(j.usage), "error:", JSON.stringify(j.error));
  console.log((j.content ?? []).map((c) => c.type + ":" + (c.text ?? "").slice(0, 1200)).join("\n---\n"));
})();
