import { quoteAiConfigured } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

const GUIDE = `You edit a proforma invoice (PI) for Ashoka Rolls LLP, a roller manufacturer in India. You get the whole PI as JSON (the "form") and an instruction from the person. Change only what they ask. Never invent prices, quantities, names or numbers they did not give.

The form (keep exactly this shape and these keys):
- client, address, attn, piNo, date (YYYY-MM-DD), challan, poRef, poDate (YYYY-MM-DD or ""), currency ("INR","USD","EUR","AED"), gstPct (a number as text, INR only), advanceDue (an amount as text, "" for none), bank (the bank details text, several lines), note (the "Note :-" sentence), terms (text), revisionNote.
- lines: an array in print order. Each line is {kind:"item"|"text", desc, qty, rate, per}. An "item" is a priced line (qty and rate as text numbers; per is "Each"). A "text" line is a line of words across the table (a heading, an option, a remark) with no qty/rate. To add a line, add an object; to remove one, leave it out; keep every other line exactly as it was.
- blocks: free text placed anywhere: an array of {at:"top"|"table"|"bank"|"end", text}. "top" is under the title, "table" is just under the table, "bank" is under the bank details, "end" is after the terms. Keep existing blocks unless told to change them.
- unitId and every key not listed: leave exactly as given.

Rules: amounts are in the PI's currency, written as plain numbers without symbols or commas. If the person asks for something the form cannot hold, or a needed number is missing (for example "add freight" with no amount), do NOT guess: leave the form unchanged and ask in "questions".
Reply with ONE JSON object only: {"form": <the whole updated form, same shape>, "reply": "one to three short plain sentences saying what you changed or what you need", "questions": [short strings, only real missing information], "summary": "one short sentence"}.`;

/** POST { form, instruction, history } -> { form, reply, questions, summary }. Nothing is saved: the document on the page updates itself. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { form, instruction = "", history = [] } = (await req.json().catch(() => ({}))) as { form?: unknown; instruction?: string; history?: { role?: string; text?: string }[] };
    if (!form || instruction.trim().length < 2) return Response.json({ error: "Type what you want changed." }, { status: 400 });
    const key = process.env.ANTHROPIC_API_KEY!.trim();
    const body = JSON.stringify({ model: MODEL, max_tokens: 16000, messages: [{ role: "user", content: `${GUIDE}\n\nFORM:\n${JSON.stringify(form)}\n\nCONVERSATION SO FAR:\n${(Array.isArray(history) ? history : []).slice(-8).map((m) => `${m.role === "user" ? "PERSON" : "YOU"}: ${String(m.text ?? "").slice(0, 800)}`).join("\n") || "(none)"}\n\nINSTRUCTION:\n${instruction.slice(0, 3000)}` }] });
    // the network can drop for a moment, or the AI service can be busy: try up to 3 times before telling the person
    let r: Response | null = null;
    for (let k = 0; k < 3 && !r; k++) {
      try {
        const x = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body, signal: AbortSignal.timeout(110000) });
        if ((x.status === 429 || x.status >= 500) && k < 2) { await new Promise((z) => setTimeout(z, 1500 * (k + 1))); continue; }
        r = x;
      } catch { if (k < 2) await new Promise((z) => setTimeout(z, 1500 * (k + 1))); }
    }
    if (!r) return Response.json({ error: "I could not reach the AI service just now (the network dropped). Press send again in a moment." }, { status: 502 });
    if (!r.ok) return Response.json({ error: `The AI service answered ${r.status}. Try again in a minute.` }, { status: 502 });
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b < a) return Response.json({ error: "The AI did not return a change. Say it again in a bit more detail." }, { status: 502 });
    const o = JSON.parse(t.slice(a, b + 1)) as { form?: unknown; questions?: string[]; summary?: string; reply?: string };
    if (!o.form) return Response.json({ error: "The AI did not return the form. Try again." }, { status: 502 });
    return Response.json({ form: o.form, questions: Array.isArray(o.questions) ? o.questions : [], summary: o.summary ?? "", reply: o.reply ?? (Array.isArray(o.questions) && o.questions.length ? o.questions.join(" ") : "") });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
