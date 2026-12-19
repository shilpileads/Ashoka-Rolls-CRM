// Live link to Tally: Tally Prime answers XML questions over HTTP (its "Enable ODBC / XML server" option, default port 9000)
// on each of the two PCs. This file only ASKS (read-only): it never writes anything into Tally.
import { query, run } from "./db";

export const TALLY_UNITS = [{ key: "ghaziabad", label: "Ghaziabad" }, { key: "ahmedabad", label: "Ahmedabad" }] as const;
export type TallyUnit = (typeof TALLY_UNITS)[number]["key"];

export async function tallyCfg(): Promise<Record<string, { url: string; company: string }>> {
  const rows = await query<{ key: string; value: string }>("SELECT key, value FROM settings WHERE key LIKE 'tally_%'").catch(() => []);
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(TALLY_UNITS.map((u) => [u.key, { url: m.get(`tally_${u.key}_url`) ?? "", company: m.get(`tally_${u.key}_company`) ?? "" }]));
}

export async function saveTallyCfg(unit: string, url: string, company: string) {
  if (!TALLY_UNITS.some((u) => u.key === unit)) throw new Error("Unknown unit.");
  const clean = url.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  for (const [k, v] of [[`tally_${unit}_url`, clean], [`tally_${unit}_company`, company.trim()]])
    await run("INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2", [k, v]);
}

async function post(addr: string, xml: string): Promise<string> {
  const res = await fetch(`http://${addr}`, { method: "POST", headers: { "content-type": "text/xml" }, body: xml, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Tally answered ${res.status}.`);
  return res.text();
}

const unesc = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();

/** The companies open in that Tally. A good first test: it proves the PC is reachable and the XML server is on. */
export async function tallyCompanies(addr: string): Promise<string[]> {
  const xml = `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>List of Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="List of Companies" ISMODIFY="No"><TYPE>Company</TYPE><NATIVEMETHOD>Name</NATIVEMETHOD></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
  const out = await post(addr, xml);
  const names = new Set<string>();
  for (const m of out.matchAll(/<COMPANY[^>]*\sNAME="([^"]+)"/g)) names.add(unesc(m[1]));
  for (const m of out.matchAll(/<NAME[^>]*>([^<]+)<\/NAME>/g)) names.add(unesc(m[1]));
  return [...names];
}

/** How many vouchers of each kind Tally holds for a date range: read-only, nothing is saved. */
export async function tallyVoucherCounts(addr: string, company: string, from: string, to: string): Promise<Record<string, number>> {
  const d = (x: string) => x.replace(/-/g, "");
  const xml = `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Data</TYPE><ID>Day Book</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${d(from)}</SVFROMDATE><SVTODATE>${d(to)}</SVTODATE>${company ? `<SVCURRENTCOMPANY>${company.replace(/&/g, "&amp;")}</SVCURRENTCOMPANY>` : ""}</STATICVARIABLES></DESC></BODY></ENVELOPE>`;
  const out = await post(addr, xml);
  const n: Record<string, number> = {};
  for (const m of out.matchAll(/<VOUCHER\b[^>]*VCHTYPE="([^"]+)"/g)) n[unesc(m[1])] = (n[unesc(m[1])] ?? 0) + 1;
  if (!Object.keys(n).length) for (const m of out.matchAll(/<VOUCHERTYPENAME>([^<]+)</g)) n[unesc(m[1])] = (n[unesc(m[1])] ?? 0) + 1;
  return n;
}
