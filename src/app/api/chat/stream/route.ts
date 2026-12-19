import { buildSystem, fileBlock, runReadOnly, type Block, type QueryTrace } from "@/lib/chat/ask";
import { ACTION_DOC, PROPOSE_TOOL, ensurePending, preview } from "@/lib/chat/actions";
import { run, one } from "@/lib/db";
import { findCandidates, readAttachments } from "@/lib/chat/docmatch";
import { openMailContext } from "@/lib/chat/openmail";
import { addMessage, createThread, ensureChatTables, threadMessages } from "@/lib/chat/store";

export const dynamic = "force-dynamic";

const HOW_THIS_BUSINESS_WORKS = `HOW THE DOCUMENTS OF THIS BUSINESS REALLY ARRIVE (read this before answering about any PO, quotation or invoice):
- One order's journey is spread over different mails, and often not on mail at all. The enquiry may have come on a mail thread, or by phone / WhatsApp / a visit, or verbally to the sales manager, and then it was never recorded. Quotations used to be sent separately, 1-2 months before, not on the enquiry thread; some quotations were never mailed at all and stayed with the manager. Even so the client may well have placed the PO. A quotation that is "with manager" or was never marked sent is still a valid match for a PO.
- Clients send POs as brand-new mails, usually with NO reference to the enquiry or the quotation number. So never ask the person for a reference and never conclude "no match" because there is no reference.
- Work it out from the EVIDENCE in the PO itself: the amount (against each quotation with and without 18% GST), the roller sizes and wording, the company, and how recent it is.
TOOLS FOR THIS: (1) find_candidates {subject, from} OR {company, text, amount} - works from a mail or from the app alone (no mail needed: a WhatsApp PO, a photo, a company name), ranks the company's enquiries and quotations (including ones that never came on mail) against the PO AND searches every company's enquiries and quotations for the same amount and roller size; shows the evidence; use it FIRST whenever the person asks which enquiry / quotation a PO, invoice or other document belongs to. (2) read_attachment {subject, from} - reads the attachments of a mail (scanned PDFs and photos are read with vision); use it whenever you need what is written in a PO, quotation or drawing. Never say you cannot read an attachment before trying read_attachment.
HOW TO ANSWER: say plainly which enquiry and quotation it most likely belongs to and why (two or three lines, the numbers that match). If two are close, name both and ask which. If nothing fits, say the enquiry was probably verbal or never recorded and the quotation stayed with the manager, and offer to record the PO on the best candidate once the person confirms, or to make a new enquiry (source Verbal) and record the PO on it. Do not pile up questions: ask at most one. NEVER write enquiry numbers such as LEG-00514 or AR/ENQ/...: they mean nothing to the person. Name an enquiry by its company, work and date (for example "Star Paper Mills, jobwork, 5 Nov") and give its link.`;

export const maxDuration = 300;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
type AnyBlock = Record<string, unknown>;

async function* sse(res: Response): AsyncGenerator<Record<string, unknown>> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) { try { yield JSON.parse(line.slice(6)); } catch { /* skip */ } }
    }
  }
}

/** POST { threadId?, text, files?, page?, mode: "chat" | "research" } -> a live stream (server-sent events) of the answer, with the web and the database as tools. */
export async function POST(req: Request) {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  const body = (await req.json().catch(() => ({}))) as { threadId?: number; text?: string; files?: { name: string; path: string }[]; page?: string; mode?: string };
  const text = (body.text ?? "").trim();
  if (!key) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
  if (!text) return Response.json({ error: "Type something first." }, { status: 400 });
  const research = body.mode === "research";
  await ensureChatTables();
  const tid = body.threadId && Number.isFinite(body.threadId) ? body.threadId : await createThread(text);
  const history = await threadMessages(tid);
  await addMessage(tid, { role: "user", content: text, files: body.files?.length ? body.files : undefined, mode: research ? "research" : "chat" });

  const files = (body.files ?? []).slice(0, 4).map(fileBlock).filter((b): b is Block => !!b);
  const messages: { role: "user" | "assistant"; content: string | unknown[] }[] = [
    ...history.slice(-30).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: files.length ? [...files, { type: "text", text }] : text },
  ];
  const openCtx = await openMailContext(text).catch(() => "");
  const system = buildSystem(body.page ?? "") + openCtx + "\n\n" + ACTION_DOC + "\n\n" + HOW_THIS_BUSINESS_WORKS + (research
    ? "\n\nRESEARCH MODE: the person wants a thorough piece of research. Plan the questions first, run many web searches (and database lookups where relevant), cross-check sources, and finish with a structured report: summary, findings with the evidence, what is uncertain, and what to do next for Ashoka. Cite the sources by name."
    : "\n\nANSWER STYLE (important): be fast and clear. Start with the verdict in one line, then at most 4 short bullets, then one line saying what to do next. Under 130 words unless the person asks for more. No long sections, headings or caution lists. If the mail is open and its details are given above, answer from them and from the attachments; use at most two tool calls, and only when the answer is not already above. Do not draft a reply unless asked. Search the web only when the question needs outside facts (for example, is this company real).");
  const tools: unknown[] = [
    PROPOSE_TOOL,
    { name: "find_candidates", description: "Rank which enquiry / quotation of the company a PO, invoice or other document (a mail in the app) most likely belongs to, from the evidence in it: amount vs each quotation (with and without GST), roller sizes, wording, recency. Needs no reference number. Pass the subject and the sender of the mail.", input_schema: { type: "object", properties: { subject: { type: "string" }, from: { type: "string", description: "sender name or address" }, email_id: { type: "string" }, client_id: { type: "number" }, company: { type: "string", description: "company name, when there is no mail (a WhatsApp or photographed PO)" }, text: { type: "string", description: "the text of the document, when there is no mail" }, amount: { type: "number", description: "the PO value, when known" } } } },
    { name: "read_attachment", description: "Read the text of the attachments (PO, quotation, drawing, invoice) of a mail and its thread. Scanned PDFs and photos are read with vision. Pass the subject and the sender of the mail.", input_schema: { type: "object", properties: { subject: { type: "string" }, from: { type: "string" }, email_id: { type: "string" }, filename: { type: "string", description: "part of the file name, optional" } } } },
    { name: "run_sql", description: "Run one read-only PostgreSQL SELECT against the Ashoka Rolls database. Returns up to 60 rows as JSON.", input_schema: { type: "object", properties: { sql: { type: "string" } }, required: ["sql"] } },
    { type: "web_search_20250305", name: "web_search", max_uses: research ? 20 : 6 },
  ];

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => { try { controller.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { /* the page was closed */ } };
      send({ t: "thread", id: tid });
      let answer = "";
      const traces: QueryTrace[] = [];
      const actionCards: { id: number; action: string; preview: string }[] = [];
      const sources = new Map<string, string>();
      try {
        for (let turn = 0; turn < (research ? 14 : 8); turn++) {
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
            body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(MODEL) ? "disabled" : "between_tools" }, max_tokens: research ? 16000 : 6000, stream: true, system, tools, messages }),
          });
          if (!res.ok) throw new Error(`AI service error ${res.status}: ${(await res.text()).slice(0, 300)}`);
          const blocks: AnyBlock[] = [];
          let stop = "";
          if (turn > 0 && answer && !answer.endsWith("\n")) { answer += "\n\n"; send({ t: "text", d: "\n\n" }); }
          for await (const ev of sse(res)) {
            const type = ev.type as string;
            if (type === "content_block_start") {
              const cb = { ...(ev.content_block as AnyBlock) };
              if (cb.type === "text") cb.text = "";
              if (cb.type === "thinking") { cb.thinking = ""; cb.signature = ""; }
              cb._json = "";
              blocks[ev.index as number] = cb;
              if (cb.type === "web_search_tool_result" && Array.isArray(cb.content)) for (const r of cb.content as AnyBlock[]) if (r.url) sources.set(String(r.url), String(r.title ?? r.url));
            } else if (type === "content_block_delta") {
              const d = ev.delta as AnyBlock, b = blocks[ev.index as number];
              if (!b) continue;
              if (d.type === "text_delta") { b.text = String(b.text ?? "") + String(d.text); answer += String(d.text); send({ t: "text", d: d.text }); }
              else if (d.type === "thinking_delta") b.thinking = String(b.thinking ?? "") + String(d.thinking ?? "");
              else if (d.type === "signature_delta") b.signature = String(b.signature ?? "") + String(d.signature ?? "");
              else if (d.type === "input_json_delta") b._json = String(b._json ?? "") + String(d.partial_json ?? "");
            } else if (type === "content_block_stop") {
              const b = blocks[ev.index as number];
              if (b && (b.type === "tool_use" || b.type === "server_tool_use")) {
                try { b.input = b._json ? JSON.parse(String(b._json)) : {}; } catch { b.input = {}; }
                if (b.name === "web_search") send({ t: "status", d: `Searching the web: ${String((b.input as AnyBlock).query ?? "")}` });
                if (b.name === "run_sql") send({ t: "status", d: "Looking it up in your data…" });
              }
            } else if (type === "message_delta") stop = String(((ev.delta as AnyBlock) ?? {}).stop_reason ?? stop);
          }
          const clean = blocks.filter(Boolean).map((b) => { const c = { ...b }; delete c._json; return c; });
          if (stop === "pause_turn") { messages.push({ role: "assistant", content: clean }); continue; }
          const uses = clean.filter((b) => b.type === "tool_use" && (b.name === "run_sql" || b.name === "propose_action" || b.name === "find_candidates" || b.name === "read_attachment"));
          if (stop !== "tool_use" || !uses.length) break;
          messages.push({ role: "assistant", content: clean });
          const results: unknown[] = [];
          for (const u of uses) {
            if (u.name === "propose_action") {
              const inp = u.input as AnyBlock; const act = String(inp.action ?? ""); const args = (inp.args ?? {}) as Record<string, unknown>;
              try {
                await ensurePending();
                const pv = await preview(act, args);
                const row = await one<{ id: number }>("INSERT INTO chat_pending (thread_id, action, args, preview) VALUES ($1,$2,$3::jsonb,$4) RETURNING id", [tid, act, JSON.stringify(args), pv]);
                send({ t: "action", id: row!.id, action: act, preview: pv });
                actionCards.push({ id: row!.id, action: act, preview: pv });
                results.push({ type: "tool_result", tool_use_id: u.id, content: "Shown to the person as a card with a Do it button. It has NOT been done yet. Tell them briefly what you set up and to press Do it." });
              } catch (err) { results.push({ type: "tool_result", tool_use_id: u.id, content: `NOT SET UP: ${(err as Error).message}`, is_error: true }); }
              continue;
            }
            if (u.name === "find_candidates" || u.name === "read_attachment") {
              send({ t: "status", d: u.name === "find_candidates" ? "Comparing the document with this company's enquiries and quotations…" : "Reading the attachments…" });
              try {
                const res = u.name === "find_candidates" ? await findCandidates(u.input as never) : await readAttachments(u.input as never);
                results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(res).slice(0, 30000) });
              } catch (err) { results.push({ type: "tool_result", tool_use_id: u.id, content: `ERROR: ${(err as Error).message}`, is_error: true }); }
              continue;
            }
            const t = await runReadOnly(String((u.input as AnyBlock).sql ?? ""));
            traces.push({ sql: t.sql, rows: t.rows.slice(0, 20), error: t.error, truncated: t.truncated });
            send({ t: "sql", sql: t.sql, rows: t.rows.length, error: t.error });
            results.push({ type: "tool_result", tool_use_id: u.id, content: t.error ? `ERROR: ${t.error}` : JSON.stringify({ rowCount: t.rows.length, truncated: !!t.truncated, rows: t.rows.slice(0, 60) }) });
          }
          messages.push({ role: "user", content: results });
        }
        const src = [...sources.entries()].slice(0, 10).map(([url, title]) => ({ title, url }));
        if (src.length) send({ t: "sources", d: src });
        await addMessage(tid, { role: "assistant", content: answer.trim() || "I couldn't produce an answer for that.", traces: [...(traces.length ? traces : []), ...actionCards.map((c) => ({ card: c }))].length ? ([...traces, ...actionCards.map((c) => ({ card: c }))] as unknown as QueryTrace[]) : undefined, sources: src.length ? src : undefined, mode: research ? "research" : "chat" });
        send({ t: "done" });
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        send({ t: "error", d: msg });
        await addMessage(tid, { role: "assistant", content: answer.trim() ? `${answer.trim()}\n\n⚠️ ${msg}` : `⚠️ ${msg}` }).catch(() => undefined);
      } finally { try { controller.close(); } catch { /* closed */ } }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
