// Sign-in for the people who use the app: a username and password each, a signed cookie, and the rules for what each role may open.
// This file must stay free of the database (it is also used by proxy.ts, which runs outside the pages): only crypto, fs and path.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const COOKIE = "ar_session";
export const SESSION_HOURS = 12;          // the usual sign-in lasts a working day
export const ADMIN_HOURS = 24 * 400;      // the admin stays signed in as long as a browser allows a cookie to last (about 13 months)
export type Role = "admin" | "md" | "entry" | "sales";
export const ROLE_LABEL: Record<string, string> = { admin: "Admin", md: "MD", entry: "Data entry", sales: "Sales manager" };

const DATA = path.resolve(process.cwd(), "..", "data");
const readFile = (f: string) => { try { return fs.readFileSync(path.join(DATA, f), "utf8").trim(); } catch { return ""; } };
const ENV_SECRET: Record<string, string> = {
  "session.secret": "SESSION_SECRET",
  "share.key": "SHARE_KEY",
  "setup.key": "SETUP_KEY",
};

/** Hosted secrets come from stable environment variables; local development keeps its existing data-file behavior. */
function keep(file: string): string {
  const envName = ENV_SECRET[file];
  if (envName) {
    const configured = process.env[envName]?.trim();
    if (configured) {
      if (configured.length < 32) throw new Error(`${envName} must contain at least 32 characters.`);
      return configured;
    }
    if (process.env.NODE_ENV === "production") throw new Error(`${envName} must be configured in production.`);
  }
  if (process.env.NODE_ENV === "production") throw new Error(`The ${file} key is not available in production.`);
  const have = readFile(file); if (have) return have;
  const made = crypto.randomBytes(32).toString("hex");
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, file), made, { flag: "wx" }); } catch { /* another part made it first */ }
  return readFile(file) || made;
}

// ---------------------------------------------------------------- passwords
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
}
export function verifyPassword(pw: string, stored: string | null | undefined): boolean {
  const m = /^scrypt\$([0-9a-f]+)\$([0-9a-f]+)$/.exec(stored ?? "");
  if (!m) { crypto.scryptSync(pw, "x", 64); return false; }   // the same work whether or not the person exists
  const want = Buffer.from(m[2], "hex"), got = crypto.scryptSync(pw, Buffer.from(m[1], "hex"), want.length);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
export const goodPassword = (pw: string) => pw.length >= 8 && pw.length <= 100;

// ---------------------------------------------------------------- the signed cookie
export interface Session { uid: number; name: string; role: string; exp: number }
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const mac = (body: string) => crypto.createHmac("sha256", keep("session.secret")).update(body).digest("base64url");
export const hoursFor = (role: string) => (role === "admin" ? ADMIN_HOURS : SESSION_HOURS);
export function signSession(s: { uid: number; name: string; role: string }): string {
  const body = b64(JSON.stringify({ ...s, exp: Math.floor(Date.now() / 1000) + hoursFor(s.role) * 3600 }));
  return `${body}.${mac(body)}`;
}
export function verifySession(token: string | null | undefined): Session | null {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try { const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session; return s.exp > Date.now() / 1000 && Number.isInteger(s.uid) ? s : null; } catch { return null; }
}

// ---------------------------------------------------------------- who may come in without signing in
/** The MD's share link comes through its own gatekeeper, which adds this key: that gatekeeper decides what the link may open. */
export function shareKeyOk(h: { get(k: string): string | null }): boolean {   // also used by this PC's own warm-up, which reads the same key file
  const k = h.get("x-share-key"); if (!k) return false;
  const want = keep("share.key");
  return k.length === want.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want));
}

/**
 * Sign-in switched off for this PC (NO_SIGN_IN=1 in app/.env.local; remove that line to bring sign-in back).
 * Only a request made on this PC itself counts: addressed to localhost, not through the share gatekeeper or any other forwarder,
 * and not sent by another website. The app also listens on this PC only (start-app.ps1), and a hosted copy has no such setting.
 */
export function openOnThisPc(h: { get(k: string): string | null }): boolean {
  if (process.env.NO_SIGN_IN !== "1" || h.get("x-share-key")) return false;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
  if (!local.test(h.get("host") ?? "")) return false;
  const via = h.get("x-forwarded-for");
  if (via && !via.split(",").every((x) => /^(::1|(::ffff:)?127\.0\.0\.1)$/.test(x.trim()))) return false;
  const origin = h.get("origin");
  return !origin || origin.startsWith("chrome-extension://") || local.test(origin.replace(/^https?:\/\//, ""));
}

// ---------------------------------------------------------------- what each role may open
/** Data entry people work in the folders: no approvals, costing, mail, tools, settings or people pages. */
const ENTRY_DENY = [
  /^\/(tools|ask|match|updates|mail|inbox|approvals|review|info-import|settings|costing|newroll|rates|cleanup|bin|import|leads-check|overview|tally|managers|po-check)(\/|$)/,
  /^\/desk\/people(\/|$)/, /^\/clients\/(sort|duplicates)(\/|$)/,
  /^\/enquiries\/\d+\/costing(\/|$)/, /^\/quotes\/\d+\/review(\/|$)/,
  /^\/api\/(admin|chat|costing|ingest|mail|tally|settings|people)(\/|$)/,
];
export const entryAllowed = (pathname: string) => !ENTRY_DENY.some((rx) => rx.test(pathname));
export const isApprover = (role: string | undefined | null) => role === "admin" || role === "md";
/** The one-time key that lets the admin make the first login (data/setup.key). */
export const setupKey = () => keep("setup.key");
/** The key behind the two icons on the admin's own Desktop (data/pc.key): they sign this PC in without typing anything. */
export const pcKey = () => keep("pc.key");
/** The cookie that lets the admin look at the app exactly as the data entry team sees it. */
export const VIEW_COOKIE = "ar_view";
export const safeNext = (n: string | null | undefined) => (n && /^\/(?!\/)/.test(n) && !n.startsWith("/login") ? n : "/desk");
