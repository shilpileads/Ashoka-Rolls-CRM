// "About this roller": two or three plain lines for the sales person, from our costing rules and a quick web search: what the roller is and what it is normally made of. Kept per roller + size so it is asked once.
import { one, run } from "./db";

const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_RESEARCH_MODEL?.trim() || "claude-sonnet-5-5";

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= run("CREATE TABLE IF NOT EXISTS roller_notes (key text PRIMARY KEY, note text NOT NULL, at timestamptz NOT NULL DEFAULT now())"));

export interface RollerAsk { roller: string; coating: string; dia: number | null; fl: number | null; pipeMetal: string }

export async function rollerNote(a: RollerAsk, fresh = false): Promise<string> {
  await ensure();
  const key = `${a.roller}|${a.coating}|${a.dia ?? ""}|${a.fl ?? ""}|${a.pipeMetal}`.toLowerCase().slice(0, 300);
  if (!fresh) { const c = await one<{ note: string }>("SELECT note FROM roller_notes WHERE key=$1", [key]); if (c) return c.note; }
  if (!KEY()) throw new Error("The AI key is not set.");
  const size = a.dia && a.fl ? `finished dia ${a.dia} mm x face length ${a.fl} mm` : a.dia ? `finished dia ${a.dia} mm` : "size not given";
  const prompt = `A paper-mill customer has asked Ashoka Rolls (rubber / ebonite / PU coated rollers) for this roller: "${a.roller}", coating "${a.coating || "not chosen"}", ${size}.
Our own costing rules: a roller of dia 800 mm and above is usually a Cast iron shell (about 90% of cases) and dia 1200-1500 is always Cast iron; a Cast iron shell takes cast iron flanges with the shaft ends, a Steel shell takes a hub on a shaft; the coating goes on the shell. This sheet currently treats the shell as: ${a.pipeMetal || "not decided"}.
Write 2 or 3 short plain lines (no bullets, no markdown, about 60 words in all) for our sales person: what this roller is and does on the machine, and what it is normally made of: shell (pipe) metal, shaft or journal metal, flange or hub construction, and anything about this size or coating that matters. Use a web search only if it helps. Do not invent figures: say "usually" when it varies. If it is a standard roll, say so; if you are unsure, say that.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": KEY()!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL(), max_tokens: 1500, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 2 }], messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`The note could not be made (${r.status}).`);
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  // the answer comes in pieces around the web citations: join them into one text, then make it three short lines at most
  const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").replace(/[*#_`>]/g, "").replace(/\s+/g, " ").trim();
  const sentences = text.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const per = Math.max(1, Math.ceil(sentences.length / 3)), lines: string[] = [];
  for (let k = 0; k < sentences.length; k += per) lines.push(sentences.slice(k, k + per).join(" "));
  const note = lines.slice(0, 3).join("\n").slice(0, 800);
  if (!note) throw new Error("No note came back.");
  await run("INSERT INTO roller_notes (key, note) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET note=$2, at=now()", [key, note]);
  return note;
}
