import { usdFmt } from "@/lib/currency";
import { printLines } from "@/lib/quoteLines";
import { one, query } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

/**
 * POST { quoteId, current, history:[{role:"user"|"assistant", text}] } -> a real conversation about the email for this quotation.
 * The assistant answers in words ("reply") and, when the person asked for a change or a new draft, gives the whole new message ("body"). Nothing is sent.
 */
export async function POST(req: Request) {
  try {
    const { quoteId, current, history } = (await req.json()) as { quoteId?: number; current?: string; history?: { role: "user" | "assistant"; text: string }[] };
    const key = process.env.ANTHROPIC_API_KEY?.trim();
    if (!key) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const msgs = (history ?? []).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim()).slice(-14);
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") return Response.json({ error: "Say something first." }, { status: 400 });
    const q = await one<{ quote_no: string; revision: number; quote_date: string; client: string; salutation: string | null; validity: string | null; delivery: string | null; payment_terms: string | null; rate_terms: string | null; gst_pct: number; subtotal: number; contact: string | null; sales_name: string | null }>(
      `SELECT q.quote_no, q.revision, q.quote_date::text AS quote_date, c.name AS client, q.salutation, q.validity, q.delivery, q.payment_terms, q.rate_terms, q.gst_pct::float8 AS gst_pct, q.subtotal::float8 AS subtotal,
              ct.name AS contact, q.sales_name
       FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN contacts ct ON ct.id=e.contact_id WHERE q.id=$1`, [Number(quoteId)]);
    if (!q) return Response.json({ error: "Quotation not found." }, { status: 404 });
    const lines = (await printLines(Number(quoteId))).filter((l) => l.qty > 0 || l.unit_price > 0);
    const usd = !!lines[0]?.usd;
    const facts = `Quotation ${q.quote_no}${q.revision > 0 ? " (revision " + q.revision + ")" : ""} dated ${q.quote_date} to ${q.client}${q.contact ? ", attention " + q.contact : ""}.
Rollers:\n${lines.map((l, i) => `${i + 1}. ${l.description} | qty ${l.qty} | ${usd ? usdFmt(l.unit_price) : `Rs ${Math.round(l.unit_price)}`} each`).join("\n")}
Total ${usd ? `${usdFmt(lines.reduce((a, l) => a + l.qty * l.unit_price, 0))} (export, in US dollars).` : `Rs ${Math.round(q.subtotal)} + ${q.gst_pct}% GST.`} Validity: ${q.validity ?? "-"}. Delivery: ${q.delivery ?? "-"}. Rate: ${q.rate_terms ?? "-"}. Payment: ${q.payment_terms ?? "-"}.
Contact at Ashoka Rolls: ${q.sales_name ?? "-"}.`;
    const system = `You help a person at Ashoka Rolls LLP (industrial rubber roller maker) write the email that goes with a quotation to a client. The quotation PDF is attached automatically, and the company signature (logo and addresses) is added automatically under the message, so never write a signature block other than the closing lines.

FACTS (use only these; never invent a price, date, spec or promise):
${facts}

THE MESSAGE AS IT STANDS NOW:
"""
${current ?? ""}
"""

You are in a chat with the person. Reply in EXACTLY this format and nothing else (no code fences, no tags):
REPLY: one or two short plain sentences to the person: what you did, the answer to their question, or one question if you truly need something.
BODY:
the COMPLETE new email message when they asked you to write, add, remove, shorten or change anything, OR the single word NOCHANGE when the message stays as it is. When you give a body: change only what they asked and keep everything else exactly as it is; plain text, no markdown; it starts with "${q.salutation ?? "Dear Sir,"}", mentions the quotation number and date and the rollers (name and size; no prices unless asked), and ends with "Thanks & Regards," then "Ashoka Rolls LLP" (no website: the signature under the message already has it).`;
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, system, messages: msgs.map((m) => ({ role: m.role, content: m.text })) }),
    });
    if (!res.ok) return Response.json({ error: `AI service error ${res.status}` }, { status: 502 });
    const data = (await res.json()) as { content: { type: string; text?: string }[] };
    const text = data.content.filter((c) => c.type === "text").map((c) => c.text).join("").trim();
    const clean = text.replace(/<[^>]*>/g, "").replace(/```[a-z]*/gi, "").trim();
    const mm = clean.match(/REPLY:\s*([\s\S]*?)\s*BODY:\s*([\s\S]*)$/i);
    const reply = (mm ? mm[1] : clean).trim().slice(0, 600) || "Done.";
    let body: string | null = mm ? mm[2].trim() : null;
    if (!body || /^NOCHANGE\b/i.test(body) || body.length < 20) body = null;
    return Response.json({ reply, body });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
