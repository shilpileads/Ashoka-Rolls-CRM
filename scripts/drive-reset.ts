// Moves the files of the small test upload to the Drive bin (recoverable) and forgets them; folders are reused.
import fs from "node:fs"; import path from "node:path"; import { OAuth2Client } from "google-auth-library";
const j = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "secrets", "google-oauth-drive.json"), "utf8"));
const c = new OAuth2Client(j.client_id, j.client_secret); c.setCredentials({ refresh_token: j.refresh_token });
const f = "C:/AshokaRolls/data/drive-sync-state.json"; const st = JSON.parse(fs.readFileSync(f, "utf8"));
async function main() { let n = 0; for (const [k, v] of Object.entries<any>(st.files)) { await c.request({ url: `https://www.googleapis.com/drive/v3/files/${v.id}`, method: "PATCH", data: { trashed: true } }); delete st.files[k]; n++; } fs.writeFileSync(f, JSON.stringify(st)); console.log("test files binned:", n); }
main().catch((e) => console.error(e.response?.data ?? e.message));
