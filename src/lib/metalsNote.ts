// "Metals" note: two short lines for the person costing (and the MD): what the shell, hub / flange and shaft of THIS roller are normally made of, and whether this sheet's choice agrees.
// From the roller, its size, what the sheet decided and why, plus a web search. No theory about what the roller does. Kept per roller + size + decision so it is asked once.
import { one, run } from "./db";

const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_RESEARCH_MODEL?.trim() || "claude-sonnet-5-5";

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= run("CREATE TABLE IF NOT EXISTS roller_notes (key text PRIMARY KEY, note text NOT NULL, at timestamptz NOT NULL DEFAULT now())"));

export interface MetalsAsk { roller: string; coating: string; dia: number | null; fl: number | null; pipe: string; hub: string; shaft: string; why: string; thk: number | null }

export async function metalsNote(a: MetalsAsk, fresh = false): Promise<string> {
  await ensure();
  const key = `m|${a.roller}|${a.coating}|${a.dia ?? ""}|${a.fl ?? ""}|${a.pipe}|${a.hub}|${a.shaft}|${a.why}|${a.thk ?? ""}`.toLowerCase().slice(0, 400);
  if (!fresh) { const c = await one<{ note: string }>("SELECT note FROM roller_notes WHERE key=$1", [key]); if (c) return c.note; }
  if (!KEY()) throw new Error("The AI key is not set.");
  const size = a.dia && a.fl ? `finished dia ${a.dia} mm x face length ${a.fl} mm` : a.dia ? `finished dia ${a.dia} mm` : "size not given";
  const prompt = `A paper-mill customer has asked Ashoka Rolls (rubber / ebonite / PU coated rollers) for this roller: "${a.roller}", coating "${a.coating || "not chosen"}", ${size}${a.thk ? `, shell thickness ${a.thk} mm` : ""}.
Our costing sheet has chosen: shell (pipe) = ${a.pipe || "not decided"}, hub = ${a.hub || "not decided"}, shaft = ${a.shaft || "not decided"} ("not used" means that part is not in this roller's build, which is correct for its shell metal: do not call it a problem). Reason: ${a.why}.
Our rules: dia 800 mm and above is usually a Cast iron shell (about 90%), dia 1200-1500 always Cast iron; a Cast iron shell takes cast iron flanges with shaft ends, a Steel shell takes a hub on a shaft.
Search the web if it helps, then write EXACTLY two short plain sentences (do not label them "Line 1" or "Line 2") (no bullets, no markdown, about 40 words in all) for the person approving the cost: line 1 = what the shell, hub or flange, and shaft of this kind of roller at this size are normally made of; line 2 = whether the sheet's choice agrees with that, or what to check (for example "check the drawing"). Nothing about what the roller does on the machine. Do not invent figures; say "usually" when it varies.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": KEY()!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL(), max_tokens: 1500, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }], messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(75_000),
  });
  if (!r.ok) throw new Error(`The note could not be made (${r.status}).`);
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").replace(/[*#_`>]/g, "").replace(/\s+/g, " ").replace(/\b(?:Line|Lines?)\s*[12]\s*[:.)-]\s*/gi, "").trim();
  const sentences = text.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const per = Math.max(1, Math.ceil(sentences.length / 2)), lines: string[] = [];
  for (let k = 0; k < sentences.length; k += per) lines.push(sentences.slice(k, k + per).join(" "));
  const note = lines.slice(0, 2).join("\n").slice(0, 500);
  if (!note) throw new Error("No note came back.");
  await run("INSERT INTO roller_notes (key, note) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET note=$2, at=now()", [key, note]);
  return note;
}
