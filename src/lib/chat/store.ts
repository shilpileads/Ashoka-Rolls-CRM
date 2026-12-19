import { one, query, run } from "../db";

export interface Thread { id: number; title: string; updated_at: string }
export interface StoredMsg { id: number; role: "user" | "assistant"; content: string; files: { name: string; path: string }[] | null; traces: unknown[] | null; sources: { title: string; url: string }[] | null; mode: string | null }

let ready: Promise<void> | null = null;
export function ensureChatTables(): Promise<void> {
  return (ready ??= (async () => {
    await run("CREATE TABLE IF NOT EXISTS chat_threads (id serial PRIMARY KEY, title text NOT NULL DEFAULT 'New chat', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())");
    await run("CREATE TABLE IF NOT EXISTS chat_messages (id serial PRIMARY KEY, thread_id int NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE, role text NOT NULL, content text NOT NULL, files jsonb, traces jsonb, sources jsonb, mode text, at timestamptz DEFAULT now())");
    await run("CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, id)");
  })().catch((e) => { ready = null; throw e; }));
}

export async function listThreads(): Promise<Thread[]> {
  await ensureChatTables();
  return query<Thread>("SELECT id, title, updated_at::text AS updated_at FROM chat_threads ORDER BY updated_at DESC LIMIT 100");
}

export async function createThread(title: string): Promise<number> {
  await ensureChatTables();
  return (await one<{ id: number }>("INSERT INTO chat_threads (title) VALUES ($1) RETURNING id", [title.slice(0, 80) || "New chat"]))!.id;
}

export async function threadMessages(id: number): Promise<StoredMsg[]> {
  await ensureChatTables();
  return query<StoredMsg>("SELECT id, role, content, files, traces, sources, mode FROM chat_messages WHERE thread_id=$1 ORDER BY id", [id]);
}

export async function addMessage(threadId: number, m: { role: "user" | "assistant"; content: string; files?: unknown; traces?: unknown; sources?: unknown; mode?: string }): Promise<void> {
  await run("INSERT INTO chat_messages (thread_id, role, content, files, traces, sources, mode) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [threadId, m.role, m.content, m.files ? JSON.stringify(m.files) : null, m.traces ? JSON.stringify(m.traces) : null, m.sources ? JSON.stringify(m.sources) : null, m.mode ?? null]);
  await run("UPDATE chat_threads SET updated_at=now() WHERE id=$1", [threadId]);
}

export async function renameThread(id: number, title: string): Promise<void> { await run("UPDATE chat_threads SET title=$2 WHERE id=$1", [id, title.slice(0, 80) || "Chat"]); }
export async function deleteThread(id: number): Promise<void> { await run("DELETE FROM chat_messages WHERE thread_id=$1", [id]); await run("DELETE FROM chat_threads WHERE id=$1", [id]); }
