// Is the AI account able to answer? The service gives no way to read the remaining credit with the app's key, so the app asks it a one-word question now and then
// (a fraction of a paisa), without making any page wait, and remembers the answer.
export interface AiStatus { out: "credit" | "key" | null; checkedAt: number }
type G = typeof globalThis & { __ai?: AiStatus; __aiBusy?: Promise<void> | null };
const g = globalThis as G;

async function probe(): Promise<void> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) { g.__ai = { out: "key", checkedAt: Date.now() }; return; }
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "OK" }] }), signal: AbortSignal.timeout(20_000),
    });
    const text = r.ok ? "" : await r.text().catch(() => "");
    if (r.ok) g.__ai = { out: null, checkedAt: Date.now() };
    else if (/credit balance is too low/i.test(text)) g.__ai = { out: "credit", checkedAt: Date.now() };
    else if (r.status === 401) g.__ai = { out: "key", checkedAt: Date.now() };
    else g.__ai = { out: g.__ai?.out ?? null, checkedAt: Date.now() };   // busy or a passing fault: say nothing new
  } catch { g.__ai = { out: g.__ai?.out ?? null, checkedAt: Date.now() }; }
}

/** Asks again now and waits for the answer (the "check again" button). */
export async function checkAiNow(): Promise<AiStatus> {
  await (g.__aiBusy ??= probe().finally(() => { g.__aiBusy = null; }));
  return g.__ai ?? { out: null, checkedAt: 0 };
}

/** What is known now; if that is old (2 minutes while it is out, 20 minutes otherwise) a fresh check is started behind the page. */
export function aiStatus(): AiStatus {
  const s = g.__ai;
  if (!s || Date.now() - s.checkedAt > (s.out ? 120_000 : 1_200_000)) void checkAiNow();
  return s ?? { out: null, checkedAt: 0 };
}
