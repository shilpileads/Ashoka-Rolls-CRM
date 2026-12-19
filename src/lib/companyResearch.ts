import { one, run } from "./db";

export interface Research {
  company: string; summary: string; location: string | null; size: string | null; products: string | null;
  uses_rolls: "yes" | "maybe" | "no"; why: string; legit: "looks real" | "unclear" | "suspicious"; red_flags: string[]; recommendation: string;
  sources: { title: string; url: string }[]; at: string;
}

const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_RESEARCH_MODEL?.trim() || "claude-sonnet-5-5";

async function ensure() {
  await run("CREATE TABLE IF NOT EXISTS company_research (mid text PRIMARY KEY, result jsonb NOT NULL, made_at timestamptz DEFAULT now())");
}

export async function cachedResearch(mid: string): Promise<Research | null> {
  await ensure();
  return (await one<{ result: Research }>("SELECT result FROM company_research WHERE mid=$1", [mid]))?.result ?? null;
}

/** Looks the sender's company up on the web and says whether it is a real buyer for rolls. The mail only supplies the names to search for. */
export async function researchCompany(mid: string, fresh = false): Promise<Research> {
  await ensure();
  if (!fresh) { const c = await cachedResearch(mid); if (c) return c; }
  if (!KEY()) throw new Error("The AI key is not set (ANTHROPIC_API_KEY in .env.local).");
  const m = await one<{ from_name: string | null; from_addr: string | null; subject: string | null; body_text: string | null; client: string | null }>(
    `SELECT m.from_name, m.from_addr, m.subject, left(m.body_text, 2500) AS body_text, c.name AS client FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.gmail_msg_id=$1`, [mid]);
  if (!m) throw new Error("Mail not found.");
  const domain = (m.from_addr ?? "").split("@")[1] ?? "";
  const sig = (m.body_text ?? "").replace(/\s+/g, " ").slice(-700);
  const prompt = `Ashoka Rolls LLP (Ghaziabad and Ahmedabad, India) makes new industrial rolls and recoats, grinds and repairs them for paper mills, packaging, textile, steel, printing and similar plants.
A mail reached its marketing mailbox. Use web search to find out who the sender's company is and whether it is a genuine prospect for Ashoka.
Sender: ${m.from_name ?? ""} <${m.from_addr ?? ""}>  (web domain: ${domain})
Company as saved: ${m.client ?? "unknown"}
Subject: ${m.subject ?? ""}
End of the mail (signature): ${sig}

Search the company's own website and reliable sources. Then reply with ONE JSON object only, no other text:
{"company":"proper name","summary":"2-3 plain sentences: what they do and where","location":"city, country or null","size":"plants, machines, employees or revenue if found, else null","products":"what they make or run","uses_rolls":"yes"|"maybe"|"no","why":"one sentence: do they run machines that need rolls like ours","legit":"looks real"|"unclear"|"suspicious","red_flags":["short points, empty if none"],"recommendation":"one sentence: quote, ask for details first, or ignore","sources":[{"title":"...","url":"https://..."}]}
Only state what you found; if you cannot find the company say so in the summary and use "unclear".`;
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": KEY()!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL(), thinking: { type: /haiku/i.test(MODEL()) ? "disabled" : "between_tools" }, max_tokens: 2500, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }], messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(170_000),
  });
  if (!r.ok) throw new Error(`Web search answered ${r.status}: ${(await r.text()).slice(0, 220)}`);
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The research did not come back in a readable form. Try again.");
  const out = JSON.parse(text.slice(a, b + 1)) as Research;
  out.at = new Date().toISOString();
  out.red_flags = Array.isArray(out.red_flags) ? out.red_flags : [];
  out.sources = Array.isArray(out.sources) ? out.sources.slice(0, 6) : [];
  await run("INSERT INTO company_research (mid, result) VALUES ($1,$2) ON CONFLICT (mid) DO UPDATE SET result=$2, made_at=now()", [mid, JSON.stringify(out)]);
  return out;
}
