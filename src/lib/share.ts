// The costing link for the MD, until the app is hosted. A small gatekeeper (tools/share/share-proxy.mjs) lets through only the costing sheets
// listed in shares.json, and a free Cloudflare address points at it. This switches the link on when needed and adds one sheet to the list.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { one, query } from "./db";
import { costingMessage, type CostLine } from "./shareMessage";
import { getBrief } from "./enquiryBrief";

const DIR = path.resolve(process.cwd(), "..", "tools", "share");
const FILE = path.join(DIR, "shares.json");
const KEEP_DAYS = 7; // a sheet leaves the link a week after it was last sent

interface Shares { enquiries: number[]; approverId: number | null; names: Record<string, { slug: string; title: string }>; at?: Record<string, string> }

const read = (): Shares => { try { const s = JSON.parse(fs.readFileSync(FILE, "utf8").replace(/^﻿/, "")) as Shares; return { enquiries: s.enquiries ?? [], approverId: s.approverId ?? null, names: s.names ?? {}, at: s.at ?? {} }; } catch { return { enquiries: [], approverId: null, names: {}, at: {} }; } };
const address = () => { try { return /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(fs.readFileSync(path.join(DIR, "address.txt"), "utf8"))?.[0] ?? ""; } catch { return ""; } };
const answers = async (base: string, ms = 8000) => { try { return (await fetch(`${base}/logo.jpg`, { signal: AbortSignal.timeout(ms), cache: "no-store" })).ok; } catch { return false; } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const powershell = (script: string) => new Promise<void>((res, rej) => execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(DIR, script)], { timeout: 90_000, windowsHide: true }, (e) => (e ? rej(e) : res())));

/** The link's address, switched on (or switched on afresh when the old address no longer answers). */
async function linkOn(): Promise<{ url: string; fresh: boolean }> {
  const old = address();
  if (old && (await answers("http://127.0.0.1:3199", 15000))) {
    for (let i = 0; i < 3; i++) { if (await answers(old, 15000)) return { url: old, fresh: false }; await wait(3000); }
  }
  await powershell("start-share.ps1").catch(() => { throw new Error("The link could not be switched on. Check that this PC is connected to the internet, then press the button again."); });
  const url = address();
  if (!url) throw new Error("The link did not give an address. Press the button again in a minute.");
  // a new address takes a few seconds to start answering
  for (let i = 0; i < 30; i++) {
    const log = (() => { try { return fs.readFileSync(path.join(DIR, "tunnel.log"), "utf8"); } catch { return ""; } })();
    if (/Registered tunnel connection/i.test(log)) break;
    await wait(1000);
  }
  await wait(6000);
  return { url, fresh: true };
}

/** Switches the link off: no sheet opens from outside until one is sent again. */
export async function linkOff(): Promise<void> {
  const s = read();
  fs.writeFileSync(FILE, JSON.stringify({ ...s, enquiries: [], names: {}, at: {} }, null, 1));
  await powershell("stop-share.ps1");
}

export interface SentCosting { url: string; fresh: boolean; md: string; phone: string; whatsapp: string; message: string }

/** Puts one enquiry's costing sheet on the link and writes the WhatsApp message to the MD. */
export async function shareCosting(enquiryId: number): Promise<SentCosting> {
  const e = await one<{ company: string }>("SELECT c.name AS company FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [enquiryId]);
  if (!e) throw new Error("That enquiry does not exist.");
  const lines = await query<CostLine>(
    `SELECT r.roll_type AS roller, r.dia::float8 AS dia, r.fl::float8 AS fl, k.total::float8 AS total, k.status, k.kind, (k.inputs::jsonb->>'option')::int AS option, en.jobwork_types AS "jobTypes"
     FROM enquiry_costings k JOIN enquiries en ON en.id=k.enquiry_id LEFT JOIN enquiry_rolls r ON r.id=k.roll_id WHERE k.enquiry_id=$1 AND k.total IS NOT NULL ORDER BY r.line_no NULLS LAST, k.id`, [enquiryId]);
  if (!lines.length) throw new Error("Save the costing first: there is no total on it yet.");
  const md = await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
  if (!md) throw new Error("No MD is set up in the app.");

  const s = read();
  const now = new Date();
  const key = String(enquiryId);
  const keep = s.enquiries.filter((id) => id !== enquiryId && now.getTime() - new Date(s.at?.[String(id)] ?? now).getTime() < KEEP_DAYS * 86_400_000);
  const names: Shares["names"] = {}, at: Record<string, string> = {};
  for (const id of keep) { if (s.names[String(id)]) names[String(id)] = s.names[String(id)]; at[String(id)] = s.at?.[String(id)] ?? now.toISOString(); }
  // a readable end to the address, for example /Costing-Devbhoomi-Pulp
  let slug = s.names[key]?.slug ?? `Costing-${e.company.replace(/^m\/s\.?\s*/i, "").replace(/[^A-Za-z0-9 ]+/g, " ").trim().split(/\s+/).slice(0, 2).join("-") || "sheet"}`;
  const taken = new Set(Object.values(names).map((n) => n.slug.toLowerCase()));
  for (let i = 2; taken.has(slug.toLowerCase()); i++) slug = `${slug.replace(/-\d+$/, "")}-${i}`;
  names[key] = { slug, title: `Costing sheet: ${e.company}` }; at[key] = now.toISOString();
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ enquiries: [...keep, enquiryId], approverId: md.id, names, at }, null, 1));

  const link = await linkOn();
  const url = `${link.url}/${slug}`;
  const message = costingMessage(e.company, lines, url, await getBrief(enquiryId).catch(() => []));
  let phone = (md.phone ?? "").replace(/\D/g, ""); if (phone.length === 10) phone = "91" + phone;
  return { url, fresh: link.fresh, md: md.name, phone, whatsapp: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`, message };
}
