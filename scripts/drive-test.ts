// Read-only check that the Drive sign-in works: asks Google who the account is and its free space. Changes nothing.
import fs from "node:fs";
import path from "node:path";
import { OAuth2Client } from "google-auth-library";
const j = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "secrets", "google-oauth-drive.json"), "utf8"));
const c = new OAuth2Client(j.client_id, j.client_secret); c.setCredentials({ refresh_token: j.refresh_token });
async function main() {
const r = await c.request<{ user: { emailAddress: string }; storageQuota: { limit?: string; usage: string } }>({ url: "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota" });
const q = r.data.storageQuota;
console.log("Signed in as:", r.data.user.emailAddress, "| used GB:", (Number(q.usage) / 1e9).toFixed(1), "| limit GB:", q.limit ? (Number(q.limit) / 1e9).toFixed(0) : "no limit shown");
}
main().catch((e) => { console.error(e.response?.data ?? e.message); process.exit(1); });
