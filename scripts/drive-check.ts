import fs from "node:fs"; import path from "node:path"; import { OAuth2Client } from "google-auth-library";
const j = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "secrets", "google-oauth-drive.json"), "utf8"));
const c = new OAuth2Client(j.client_id, j.client_secret); c.setCredentials({ refresh_token: j.refresh_token });
const st = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/drive-sync-state.json", "utf8"));
async function main() { const r = await c.request<any>({ url: `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(`'${st.root}' in parents and trashed=false`)}&fields=files(name,mimeType)&pageSize=5` }); console.log(JSON.stringify(r.data.files));
  const id = Object.values<any>(st.files)[0].id; const m = await c.request<any>({ url: `https://www.googleapis.com/drive/v3/files/${id}?fields=name,size,mimeType,webViewLink` }); console.log(JSON.stringify(m.data)); }
main().catch((e) => console.error(e.response?.data ?? e.message));
