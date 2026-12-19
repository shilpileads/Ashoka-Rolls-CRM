// Small in-memory result cache. Anything that changes data clears it, so numbers are never stale after an edit.
type Entry = { t: number; v: unknown };
type G = typeof globalThis & { __arCache?: Map<string, Entry>; __arInflight?: Map<string, Promise<unknown>> };
const g = globalThis as G;
const store = (g.__arCache ??= new Map<string, Entry>());
const inflight = (g.__arInflight ??= new Map<string, Promise<unknown>>());

type Warm = typeof globalThis & { __rewarm?: () => Promise<void>; __rewarmTimer?: ReturnType<typeof setTimeout> };
/** Any edit clears the cache so numbers are never stale; a few seconds after the last edit the heavy lists are rebuilt in the background, so the next click is not the one that pays for it. */
export const clearCache = () => {
  (globalThis as { __coIndex?: unknown }).__coIndex = undefined;   // the company list used by the smart search is rebuilt after any edit
  store.clear();
  const w = globalThis as Warm;
  if (w.__rewarm) { clearTimeout(w.__rewarmTimer); w.__rewarmTimer = setTimeout(() => { void w.__rewarm!().catch(() => {}); }, 5000); }
};
/** Change cached values in place (for a tiny edit such as a review tick) without throwing the whole cache away. */
export function patchCached(prefix: string, fn: (v: unknown) => void) { for (const [k, e] of store) if (k.startsWith(prefix)) fn(e.v); }

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v as T;
  if (hit) { // the value is old but still here: show it now and refresh it in the background, so nobody waits for the rebuild
    if (!inflight.has(key)) inflight.set(key, fn().then((v) => { store.set(key, { t: Date.now(), v }); return v; }).catch(() => hit.v).finally(() => inflight.delete(key)));
    return hit.v as T;
  }
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn().then((v) => { store.set(key, { t: Date.now(), v }); return v; }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Stable cache key: key order, undefined, empty lists and false flags do not matter. */
export function keyOf(v: unknown): string {
  const norm = (x: unknown): unknown => {
    if (Array.isArray(x)) { const a = x.map(norm).filter((i) => i !== undefined); return a.length ? a : undefined; }
    if (x && typeof x === "object") {
      const o: Record<string, unknown> = {};
      for (const k of Object.keys(x as object).sort()) { const n = norm((x as Record<string, unknown>)[k]); if (n !== undefined) o[k] = n; }
      return Object.keys(o).length ? o : undefined;
    }
    return x === false || x === null || x === "" ? undefined : x;
  };
  return JSON.stringify(norm(v)) ?? "";
}
