// Long jobs (sorting mails, matching records) run inside the app, one at a time, so the app stays usable while they work.
export interface JobState { name: string; running: boolean; startedAt: number | null; finishedAt: number | null; lines: string[]; error: string | null }
type G = typeof globalThis & { __jobs?: Record<string, JobState> };
const g = globalThis as G;
const store = (g.__jobs ??= {});

export const jobStates = () => Object.values(store);
export const anyJobRunning = () => Object.values(store).some((j) => j.running);

export function startJob(name: string, fn: (log: (s: string) => void) => Promise<void>): JobState {
  const cur = store[name];
  if (cur?.running) return cur;
  const st: JobState = { name, running: true, startedAt: Date.now(), finishedAt: null, lines: [], error: null };
  store[name] = st;
  const log = (s: string) => { st.lines.push(`${new Date().toLocaleTimeString("en-GB")} ${s}`); if (st.lines.length > 200) st.lines.shift(); };
  void fn(log).catch((e) => { st.error = String((e as Error).message ?? e); log("FAILED: " + st.error); }).finally(() => { st.running = false; st.finishedAt = Date.now(); });
  return st;
}
