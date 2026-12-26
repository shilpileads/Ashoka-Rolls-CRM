import fs from "node:fs";
import path from "node:path";
import { JWT, OAuth2Client } from "google-auth-library";

const KEY_PATH = process.env.GOOGLE_SA_KEY ?? path.resolve(process.cwd(), "..", "secrets", "google-service-account.json");
const OAUTH_PATH = process.env.GOOGLE_OAUTH ?? path.resolve(process.cwd(), "..", "secrets", "google-oauth.json");
export const SEND_AS = process.env.GMAIL_SEND_AS ?? "marketing@ashokarolls.com";

type CG = typeof globalThis & { __gmailCalls?: number[] };
/** Every Gmail call the app makes is counted, so the real volume can be seen (GET /api/mail/sync shows calls in the last hour). */
export const countCall = () => { const g = globalThis as CG; const a = (g.__gmailCalls ??= []); a.push(Date.now()); if (a.length > 20000) a.splice(0, 10000); };
export const callsLastHour = () => ((globalThis as CG).__gmailCalls ?? []).filter((t) => t > Date.now() - 3600_000).length;
export const gmailConfigured = () => fs.existsSync(OAUTH_PATH) || fs.existsSync(KEY_PATH);

export interface Attachment { filename: string; mime: string; content: Buffer }

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64");
const wrap = (s: string) => s.replace(/(.{76})/g, "$1\r\n");
const hdr = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

export interface InlineImage { cid: string; filename: string; mime: string; content: Buffer }

export function buildMime(o: { from: string; to: string; cc?: string; subject: string; inReplyTo?: string; references?: string; text: string; html?: string; inline?: InlineImage[]; attachments: Attachment[] }) {
  const id = Math.random().toString(36).slice(2);
  const outer = `=_ar_${id}`, rel = `=_rel_${id}`, alt = `=_alt_${id}`;
  const textPart = ["Content-Type: text/plain; charset=\"UTF-8\"", "Content-Transfer-Encoding: base64", "", wrap(b64(o.text))];
  const lines = [
    `From: Ashoka Rolls LLP <${o.from}>`,
    `To: ${o.to}`,
    ...(o.cc ? [`Cc: ${o.cc}`] : []),
    `Subject: ${hdr(o.subject)}`,
    ...(o.inReplyTo ? [`In-Reply-To: ${o.inReplyTo}`, `References: ${o.references ?? o.inReplyTo}`] : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${outer}"`,
    "",
    `--${outer}`,
  ];
  if (o.html) {
    lines.push(`Content-Type: multipart/related; boundary="${rel}"`, "", `--${rel}`, `Content-Type: multipart/alternative; boundary="${alt}"`, "",
      `--${alt}`, ...textPart,
      `--${alt}`, "Content-Type: text/html; charset=\"UTF-8\"", "Content-Transfer-Encoding: base64", "", wrap(b64(o.html)),
      `--${alt}--`);
    for (const im of o.inline ?? []) lines.push(`--${rel}`, `Content-Type: ${im.mime}; name="${im.filename}"`, "Content-Transfer-Encoding: base64", `Content-ID: <${im.cid}>`, `Content-Disposition: inline; filename="${im.filename}"`, "", wrap(b64(im.content)));
    lines.push(`--${rel}--`);
  } else lines.push(...textPart);
  for (const a2 of o.attachments) {
    lines.push(
      `--${outer}`,
      `Content-Type: ${a2.mime}; name="${a2.filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${a2.filename}"`,
      "",
      wrap(b64(a2.content)),
    );
  }
  lines.push(`--${outer}--`, "");
  return lines.join("\r\n");
}

/**
 * Access token for marketing@. Two ways in, whichever file exists:
 *  - secrets/google-oauth.json  : one-time sign-in as marketing@ (no service-account key needed; works under "secure by default")
 *  - secrets/google-service-account.json : service account with domain-wide delegation
 */
const oauthPathFor = (box: string) => (box === "marketing" ? OAUTH_PATH : path.resolve(path.dirname(OAUTH_PATH), `google-oauth-${box}.json`));
/** Other mailboxes that have been signed in (secrets/google-oauth-<name>.json). */
export const extraMailboxes = (): string[] =>
  fs.existsSync(path.dirname(OAUTH_PATH))
    ? fs.readdirSync(path.dirname(OAUTH_PATH)).map((f) => /^google-oauth-([a-z0-9]+)\.json$/.exec(f)?.[1]).filter((x): x is string => !!x && x !== "client")
    : [];

const tokenCache = new Map<string, { t: string; exp: number }>();
/** A Google access token lasts an hour: it is reused for 50 minutes instead of asked for again on every call. */
async function accessToken(scope: string, box = "marketing"): Promise<string> {
  const k = `${box}|${scope}`; const hit = tokenCache.get(k);
  if (hit && hit.exp > Date.now()) return hit.t;
  const t = await accessTokenFresh(scope, box);
  tokenCache.set(k, { t, exp: Date.now() + 50 * 60_000 });
  return t;
}
async function accessTokenFresh(scope: string, box = "marketing"): Promise<string> {
  if (fs.existsSync(oauthPathFor(box))) {
    const o = JSON.parse(fs.readFileSync(oauthPathFor(box), "utf8")) as { client_id: string; client_secret: string; refresh_token: string };
    const c = new OAuth2Client(o.client_id, o.client_secret);
    c.setCredentials({ refresh_token: o.refresh_token });
    const t = (await c.getAccessToken()).token;
    if (!t) throw new Error("Google refused the saved sign-in. Run the sign-in step again (npx tsx scripts/google-login.ts).");
    return t;
  }
  if (!fs.existsSync(KEY_PATH)) throw new Error("Gmail is not connected yet. See docs/GOOGLE-SETUP.md.");
  const key = JSON.parse(fs.readFileSync(KEY_PATH, "utf8"));
  const jwt = new JWT({ email: key.client_email, key: key.private_key, scopes: [scope], subject: SEND_AS });
  const t = (await jwt.getAccessToken()).token;
  if (!t) throw new Error("Google refused the key: check that domain-wide delegation lists the Gmail scopes.");
  return t;
}

/** Access token for reading marketing@. */
export const readToken = (box = "marketing") => accessToken("https://www.googleapis.com/auth/gmail.readonly", box);
/** Access token that may put labels on mails (needs the sign-in done with the label permission). */
export const modifyToken = (box = "marketing") => accessToken("https://www.googleapis.com/auth/gmail.modify", box);

export async function sendMail(o: { to: string; cc?: string; subject: string; threadId?: string; inReplyTo?: string; references?: string; text: string; html?: string; inline?: InlineImage[]; attachments: Attachment[] }) {
  if (!gmailConfigured()) throw new Error("Gmail is not connected yet. See docs/GOOGLE-SETUP.md.");
  const token = await accessToken("https://www.googleapis.com/auth/gmail.send");
  const raw = Buffer.from(buildMime({ from: SEND_AS, ...o })).toString("base64url");
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(o.threadId ? { raw, threadId: o.threadId } : { raw }),
  });
  if (!res.ok) throw new Error(`Gmail send failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as { id: string; threadId: string };
}
