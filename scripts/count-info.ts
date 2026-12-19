// READ-ONLY. Streams the info@ Takeout file and counts it against what the app already holds. Stores nothing.
import fs from "node:fs";
import path from "node:path";
import { readMbox } from "../src/lib/ingest/mbox";

const file = process.argv[2];
const known: [string, string, number, string][] = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "data", "known-mail.json"), "utf8"));
const knownMid = new Set(known.map((k) => k[0]).filter(Boolean));
const bySubj = new Map<string, number[]>();
for (const k of known) if (k[1].length > 8) (bySubj.get(k[1]) ?? bySubj.set(k[1], []).get(k[1])!).push(k[2]);

const decode = (s: string) => s.replace(/=\?([\w-]+)\?([BbQq])\?([^?]*)\?=/g, (_m, cs, enc, txt) => {
  try { const b = enc.toUpperCase() === "B" ? Buffer.from(txt, "base64") : Buffer.from(txt.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_x: string, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1"); return new TextDecoder(/utf/i.test(cs) ? "utf-8" : "windows-1252").decode(b); } catch { return txt; }
});
const header = (h: string, name: string) => { const m = new RegExp(`^${name}:[ \t]*((?:.*)(?:\r?\n[ \t].*)*)`, "im").exec(h); return m ? decode(m[1].replace(/\r?\n[ \t]+/g, " ")).trim() : ""; };

(async () => {
  const st = { total: 0, have: 0, copy: 0, fresh: 0, noMid: 0 };
  const years: Record<string, number> = {}, doms: Record<string, number> = {}, freshByYear: Record<string, number> = {};
  const outFresh: string[] = [];
  let first = Infinity, last = 0, n = 0;
  const t0 = Date.now();
  for await (const raw of readMbox(file)) {
    const head = raw.subarray(0, 16384).toString("latin1");
    const h = head.split(/\r?\n\r?\n/)[0];
    const mid = header(h, "Message-ID").toLowerCase().replace(/[<>\s]/g, "");
    const subj = header(h, "Subject");
    const from = header(h, "From").toLowerCase();
    const dt = new Date(header(h, "Date")); const ts = isNaN(dt.getTime()) ? 0 : Math.floor(dt.getTime() / 1000);
    st.total++; if (ts) { first = Math.min(first, ts); last = Math.max(last, ts); }
    const y = ts ? new Date(ts * 1000).getUTCFullYear() : 0; years[y] = (years[y] ?? 0) + 1;
    if (!mid) st.noMid++;
    const ns = subj.toLowerCase().replace(/^((re|fwd?|fw)[: ]+)+/i, "");
    if (mid && knownMid.has(mid)) { st.have++; continue; }
    const near = ns.length > 8 && (bySubj.get(ns) ?? []).some((t) => Math.abs(t - ts) <= 7 * 86400);
    if (near) { st.copy++; continue; }
    st.fresh++; freshByYear[y] = (freshByYear[y] ?? 0) + 1;
    const d = (/@([\w.-]+)/.exec(from)?.[1] ?? "?").replace(/^.*\.(\w+\.\w+)$/, "$1"); doms[d] = (doms[d] ?? 0) + 1;
    if (++n % 5000 === 0) console.log(`...${st.total} read, ${((Date.now() - t0) / 1000) | 0}s`);
  }
  const top = Object.entries(doms).sort((a, b) => b[1] - a[1]).slice(0, 25);
  const res = { ...st, from: new Date(first * 1000).toISOString().slice(0, 10), to: new Date(last * 1000).toISOString().slice(0, 10), years, freshByYear, topSenderDomainsOfNew: top, seconds: ((Date.now() - t0) / 1000) | 0 };
  fs.writeFileSync(path.resolve(process.cwd(), "..", "data", "info-count.json"), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res));
  process.exit(0);
})();
