// One-time sign-in so the app can read a mailbox. Run:
//   npx tsx scripts/google-login.ts          -> marketing@ (saved as secrets/google-oauth.json, also used for sending)
//   npx tsx scripts/google-login.ts info     -> info@      (saved as secrets/google-oauth-info.json, read-only use)
// Needs secrets/google-oauth-client.json (the OAuth "Desktop app" client you download from Google Cloud).
// It opens a Google page; sign in AS marketing@ashokarolls.com and press Allow. The result is saved to secrets/google-oauth.json.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { exec } from "node:child_process";
import { OAuth2Client } from "google-auth-library";

const dir = path.resolve(process.cwd(), "..", "secrets");
// the Drive connection has its own Google project and key file, so the mail connection is left exactly as it is
const clientFile = path.join(dir, "google-oauth-client-drive.json");
if (!fs.existsSync(clientFile)) {
  console.error(`Missing ${clientFile}. Download the OAuth client JSON from Google Cloud and save it there (see the steps).`);
  process.exit(1);
}
const raw = JSON.parse(fs.readFileSync(clientFile, "utf8"));
const cfg = raw.installed ?? raw.web ?? raw;
const box = (process.argv[2] ?? "marketing").toLowerCase().replace(/[^a-z0-9]/g, "");
const email = `${box}@ashokarolls.com`;
const outFile = "google-oauth-drive.json";   // a separate token, so the mail connection is left exactly as it is
const PORT = 53682;
const redirect = `http://127.0.0.1:${PORT}/`;
const client = new OAuth2Client(cfg.client_id, cfg.client_secret, redirect);
const url = client.generateAuthUrl({
  access_type: "offline", prompt: "consent",
  scope: ["https://www.googleapis.com/auth/drive.file"],
  login_hint: email,
});

const server = http.createServer(async (req, res) => {
  const code = new URL(req.url ?? "/", redirect).searchParams.get("code");
  if (!code) { res.end("Waiting for Google…"); return; }
  try {
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Remove the app at myaccount.google.com/permissions and run this again.");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, outFile), JSON.stringify({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: tokens.refresh_token }, null, 2));
    res.end("Connected. You can close this tab and return to the app.");
    console.log(`Connected ${email}. Saved secrets/${outFile}.`);
  } catch (e) {
    res.end("Failed: " + (e as Error).message);
    console.error(e);
  }
  server.close();
  setTimeout(() => process.exit(0), 300);
});
server.listen(PORT, "127.0.0.1", () => {
  console.log("Opening Google sign-in… (if nothing opens, copy this address into your browser)\n" + url + "\n");
  exec(`start "" "${url}"`);
});
