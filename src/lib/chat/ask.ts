import { getDb } from "../db";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_DOC } from "./schemaDoc";
import { companyProfile } from "../profile";
import { safeAttachmentPath } from "../files";

export interface ChatMsg { role: "user" | "assistant"; content: string; files?: { name: string; path: string }[] }
export interface QueryTrace { sql: string; rows: Record<string, unknown>[]; error?: string; truncated?: boolean }

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const MAX_ROWS_UI = 200;
const MAX_ROWS_MODEL = 60;

export const chatConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|vacuum|call|execute|set|reset|lock|listen|notify|do)\b|set_config|pg_(read|write|ls|sleep|terminate|cancel)|;/i;

/** Runs one SELECT inside a read-only transaction. Writes are impossible even if validation were bypassed. */
export async function runReadOnly(sql: string): Promise<QueryTrace> {
  const s = sql.trim().replace(/;+\s*$/, "");
  if (!/^(select|with)\b/i.test(s) || FORBIDDEN.test(s)) {
    return { sql, rows: [], error: "Only a single read-only SELECT is allowed." };
  }
  const db = await getDb();
  try {
    const rows = await db.transaction(async (tx) => {
      await tx.query("SET TRANSACTION READ ONLY");
      await tx.query("SET LOCAL statement_timeout = 8000");
      const r = await tx.query<Record<string, unknown>>(`SELECT * FROM (${s}) AS q LIMIT ${MAX_ROWS_UI + 1}`);
      return r.rows;
    });
    return { sql: s, rows: rows.slice(0, MAX_ROWS_UI), truncated: rows.length > MAX_ROWS_UI };
  } catch (e) {
    return { sql: s, rows: [], error: String((e as Error).message ?? e).slice(0, 300) };
  }
}

export type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: { sql?: string } }
  | { type: "tool_result"; tool_use_id: string; content: string };

const GENERAL = `

You are also the everyday AI assistant for Ashoka Rolls LLP, available on every page of the app. Besides answering questions from the data you can read and explain attached drawings and documents, draft and polish emails and WhatsApp messages, translate, summarise, do calculations and give practical advice, like a normal chat assistant. Be short and concrete. You cannot change anything in the app: you can only read data and give text the user may copy. If the user is looking at a particular page, the PAGE line below says which; use it when they say "this" or "here". When you are not sure whether Ashoka Rolls makes or does something, say so and say who to ask (Mohit or Manoj); never guess. When you name an enquiry, quotation or company you looked up, link it like [AR/ENQ/2026-27/0234](/enquiries/ID) when you know the id.`;

export function fileBlock(f: { name: string; path: string }): Block | null {
  const p = safeAttachmentPath(f.path);
  if (!p || !fs.existsSync(p) || fs.statSync(p).size > 25 * 1024 * 1024) return null;
  const ext = path.extname(p).slice(1).toLowerCase();
  const data = fs.readFileSync(p).toString("base64");
  if (ext === "pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data } } as unknown as Block;
  const kind = ext === "jpg" ? "jpeg" : ext;
  if (["png", "jpeg", "gif", "webp"].includes(kind)) return { type: "image", source: { type: "base64", media_type: `image/${kind}`, data } } as unknown as Block;
  return null;
}

export function buildSystem(pageContext = ""): string {
  return `${SCHEMA_DOC}${GENERAL}\n\nWHAT ASHOKA ROLLS MAKES AND DOES:\n${companyProfile().slice(0, 9000)}\n\nYou can also search the web (web_search) for a company, a material, a standard, a competitor or a price, and you should whenever the answer is not in the database. Say which part of an answer came from the web and give the source.

PAGE: ${pageContext.slice(0, 600) || "(none)"}\nToday is ${new Date().toISOString().slice(0, 10)}.`;
}

export async function ask(history: ChatMsg[], pageContext = ""): Promise<{ answer: string; traces: QueryTrace[]; usage: { input: number; output: number } }> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("The AI assistant is not connected yet: add ANTHROPIC_API_KEY to C:\\AshokaRolls\\app\\.env.local and restart the app.");

  const recent = history.slice(-24);
  const messages: { role: "user" | "assistant"; content: string | Block[] }[] = recent.map((m, i) => {
    const blocks = i === recent.length - 1 && m.role === "user" ? (m.files ?? []).slice(0, 3).map(fileBlock).filter((b): b is Block => !!b) : [];
    return { role: m.role, content: blocks.length ? [...blocks, { type: "text", text: m.content }] : m.content };
  });
  const system = buildSystem(pageContext);
  const traces: QueryTrace[] = [];
  const usage = { input: 0, output: 0 };
  const tools = [{
    name: "run_sql",
    description: "Run one read-only PostgreSQL SELECT against the Ashoka Rolls database. Returns up to 60 rows as JSON.",
    input_schema: { type: "object", properties: { sql: { type: "string", description: "A single SELECT or WITH query" } }, required: ["sql"] },
  }, { type: "web_search_20250305", name: "web_search", max_uses: 6 }]; // the web, for anything that is not in the data: a company, a standard, a material, a price

  for (let turn = 0; turn < 8; turn++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(MODEL) ? "disabled" : "between_tools" }, max_tokens: 6000, system, tools, messages }),
    });
    if (!res.ok) throw new Error(`AI service error ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { content: Block[]; stop_reason: string; usage?: { input_tokens: number; output_tokens: number } };
    usage.input += data.usage?.input_tokens ?? 0;
    usage.output += data.usage?.output_tokens ?? 0;

    const uses = data.content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use" && (b as { name?: string }).name === "run_sql");
    if (data.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: data.content }); continue; } // a long web search: carry on
    if (data.stop_reason !== "tool_use" || uses.length === 0) {
      const answer = data.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n").trim();
      return { answer: answer || "I couldn't produce an answer for that.", traces, usage };
    }
    messages.push({ role: "assistant", content: data.content });
    const results: Block[] = [];
    for (const u of uses) {
      const t = await runReadOnly(u.input.sql ?? "");
      traces.push(t);
      results.push({
        type: "tool_result", tool_use_id: u.id,
        content: t.error ? `ERROR: ${t.error}` : JSON.stringify({ rowCount: t.rows.length, truncated: !!t.truncated, rows: t.rows.slice(0, MAX_ROWS_MODEL) }),
      });
    }
    messages.push({ role: "user", content: results });
  }
  return { answer: "That question needed too many steps. Try asking it in a narrower way.", traces, usage };
}
