import { quoteAiConfigured } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

const GUIDE = `You edit a quotation form for Ashoka Rolls LLP (makes, recoats, grinds and repairs industrial rolls for paper mills). You are given the WHOLE form as JSON and an instruction in plain words. Return the WHOLE form as JSON again with exactly what was asked changed and everything else untouched. Any field in the form may be changed.

Form shape (all values are strings unless shown):
- header: currency ("INR" rupees | "USD" US dollars: what the whole quotation is priced and printed in), exchangeRate (rupees for 1 USD, "" if not given; it does not print), client (name printed after M/s.), attn (person), attnOn (bool, show "Kind Attn"), salutation ("Dear Sir,"), date (YYYY-MM-DD), sales (sales person who signs), salesPhone, notes (internal, not printed), extraTerm (one extra printed term, "" = none)
- terms: Validity, Delivery, Rate, Payment, GST, each {on:bool, v:text printed}. on:false hides that term.
- manufacturing: pipe, gud, jour, bal, each {on, v}: the "Manufacturing & Design Concept" points (Manufactured with ..., Fitted with ..., journals, dynamic balance). balanceNote {on, v}: the note about dynamic balancing.
- lines[]: one per roll, in order. Fields: kind ("new" new roll | "coat" recoating | "grind" grinding | "repair" repair | "custom" other), roller (roll name, e.g. "Press Top Roll"), coating, dia (mm, finished dia), fl (face length mm), qty, rateMode ("std"|"min"|"manual"), rate (Rs per sq cm when manual), price (fixed price each in Rs; for new/repair/custom lines this IS the price), extra (array of extra lines printed under the roll, each one text such as "Pipe thickness : 55 mm"), desc (full text of a "custom" line), camber, od (pipe outer dia mm), thk (pipe wall thickness mm), bearingNo, bearingCentre (mm), titleTail (words after the coating in the heading), and costing-sheet fields pipeLen, pipeRate, castingKg, castingRate, shaftDia, shaftLen, shaftRate, machining, sub1..sub4, marginPct, coatAllow, shaftTol, jLens, material, constr, drawConstr, shellMat, coatThk.

- introText: the opening sentence printed under the greeting. closingText: the closing sentence. freeBlocks: array of {at, text}: extra paragraphs printed exactly as written, at "greeting" (under the opening sentence), "table" (below the roll table), "terms" (after the terms) or "end" (after the closing sentence). To print anything the user asks that has no field, add one; to remove one, leave it out.
- lines[].printed: the full text printed for that roll (first line = the heading, then the spec lines). Change it ONLY when the user asks to reword what prints for a roll (take a word out of the roll name, rename the heading, add or remove a spec line, show it as "Option A"); otherwise return it exactly as given. Never put the price in it.
- a text-only row, for example a heading "OPTION A", "OR" or "Alternative option" between two rolls: a line with kind "custom", textOnly true, desc = the text, qty "0", price "0". It prints in the table with no number, quantity or price. To put one between roll 1 and roll 2, insert it between them in the lines array. Never give a text row a price.
- manufacturing can also hold extra keys x1, x2...: free lines {on, v} printed exactly as typed. To add one, add a new key (x3 ...) with on:true and the exact line.
- Two alternative prices for the same roller: start each roll's printed heading with "Option A", "Option B", and add a freeBlocks "table" paragraph saying they are alternatives. Never add the prices of alternatives together.

- US dollars: asked to quote in USD / dollars, set header.currency to "USD". lines[].usd is the price each in US dollars; "" means the rupee price is converted at exchangeRate. Never make up an exchange rate: when exchangeRate is "", ask for it.

Rules:
- To ADD something a roll prints (pipe thickness, a note, hardness, bearing housing...) when a dedicated field exists (thk pipe wall thickness, od, bearingNo, bearingCentre, camber) set ONLY that field (it prints by itself; never also add an "extra" line for it). For anything without a dedicated field put one line in that roll's "extra" array. Keep the "extra" lines already there.
- "all rolls" or no roll named = every line. "second roll" = lines[1].
- To add a roll, append a line object with kind and the fields you know; to remove one, leave it out; to copy one ("one more same as roll 1") copy its fields.
- Only use figures the user gave or that are already in the form. Never invent a price, size or thickness. If a figure is needed but missing, leave things as they are and say so in "questions".
- Keep wording the user typed for printed text (capitalise sensibly). Numbers as digits.
You are talking with a person in a chat. Read CONVERSATION SO FAR for what was already said and done (they may say "same for roll 2", "undo that", "no, the other one").
Reply with ONE JSON object only: {"form": <the whole updated form, same shape>, "reply": "what you say back, like a helpful colleague: one to four short plain sentences, saying what you changed and anything they should check, or asking the one thing you need. If they only asked a question, said hello or are thinking aloud, answer it and return the form exactly as given", "questions": [short strings, only real missing information], "summary": "one short sentence saying what you changed"}`;

/** POST { form, instruction } -> { form, questions, summary }. Nothing is saved: the quotation form updates itself from it. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { form, instruction = "", history = [] } = (await req.json().catch(() => ({}))) as { form?: unknown; instruction?: string; history?: { role?: string; text?: string }[] };
    if (!form || instruction.trim().length < 2) return Response.json({ error: "Type what you want changed." }, { status: 400 });
    const key = process.env.ANTHROPIC_API_KEY!.trim();
    // the network can drop for a moment ("fetch failed"), or the AI service can be busy: try again up to 3 times before telling the person
    let r: Response | null = null, lastErr: unknown = null;
    for (let k = 0; k < 3 && !r; k++) {
      try {
        const x = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: MODEL, max_tokens: 16000, messages: [{ role: "user", content: `${GUIDE}\n\nFORM:\n${JSON.stringify(form)}\n\nCONVERSATION SO FAR:\n${(Array.isArray(history) ? history : []).slice(-8).map((m) => `${m.role === "user" ? "PERSON" : "YOU"}: ${String(m.text ?? "").slice(0, 800)}`).join("\n") || "(none)"}\n\nINSTRUCTION:\n${instruction.slice(0, 3000)}` }] }),
          signal: AbortSignal.timeout(110000),
        });
        if ((x.status === 429 || x.status >= 500) && k < 2) { lastErr = new Error(`status ${x.status}`); await new Promise((z) => setTimeout(z, 1500 * (k + 1))); continue; }
        r = x;
      } catch (e) { lastErr = e; if (k < 2) await new Promise((z) => setTimeout(z, 1500 * (k + 1))); }
    }
    if (!r) return Response.json({ error: "I could not reach the AI service just now (the network dropped). Press send again in a moment." + (lastErr instanceof Error ? "" : "") }, { status: 502 });
    if (!r.ok) return Response.json({ error: `The AI service answered ${r.status}. Try again in a minute.` }, { status: 502 });
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b < a) return Response.json({ error: "The AI did not return a change. Say it again in a bit more detail." }, { status: 502 });
    const o = JSON.parse(t.slice(a, b + 1)) as { form?: unknown; questions?: string[]; summary?: string; reply?: string };
    if (!o.form) return Response.json({ error: "The AI did not return the form. Try again." }, { status: 502 });
    return Response.json({ form: o.form, questions: Array.isArray(o.questions) ? o.questions : [], summary: o.summary ?? "", reply: o.reply ?? "" });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
