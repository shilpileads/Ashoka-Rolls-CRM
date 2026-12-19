// Uploads the files listed in a manifest (made by drive-manifest.ts) to Google Drive (marketing@), under
// "ASHOKA ROLLS -ERP/CRM-ALL DOCS". Safe to stop and start again: what is already uploaded is remembered in
// C:/AshokaRolls/data/drive-sync-state.json and skipped. Never deletes or changes anything in the app.
//   npx tsx scripts/drive-upload.ts <manifest.json> [limit]
import fs from "node:fs";
import path from "node:path";
import { OAuth2Client } from "google-auth-library";

const ROOT_NAME = "ASHOKA ROLLS -ERP/CRM-ALL DOCS";
const STATE = "C:/AshokaRolls/data/drive-sync-state.json";
interface Item { src: string; company: string; clientId: number; type: string; date: string; folder: string; name: string; rec: string }
interface State { root?: string; folders: Record<string, string>; files: Record<string, { id: string; path: string; size: number }>; failed: Record<string, string> }
const state: State = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { folders: {}, files: {}, failed: {} };
const save = () => { fs.writeFileSync(STATE + ".tmp", JSON.stringify(state)); fs.renameSync(STATE + ".tmp", STATE); };

const j = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", "secrets", "google-oauth-drive.json"), "utf8"));
const auth = new OAuth2Client(j.client_id, j.client_secret); auth.setCredentials({ refresh_token: j.refresh_token });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T>(opts: Parameters<OAuth2Client["request"]>[0], tries = 6): Promise<T> {
  for (let i = 1; ; i++) {
    try { return (await auth.request<T>(opts)).data; }
    catch (e: any) {
      const s = e.response?.status ?? e.code; const retry = [403, 429, 500, 502, 503, 504, "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND"].includes(s) || /socket|network|fetch|timeout/i.test(e.message ?? "");
      if (!retry || i >= tries) throw e;
      await sleep(Math.min(60000, 1500 * 2 ** i));
    }
  }
}
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const pending = new Map<string, Promise<string>>();
async function folder(pathKey: string, name: string, parent: string): Promise<string> {
  if (state.folders[pathKey]) return state.folders[pathKey];
  let p = pending.get(pathKey); if (p) return p;
  p = (async () => {
    const f = await api<{ id: string }>({ url: "https://www.googleapis.com/drive/v3/files?fields=id", method: "POST", data: { name, mimeType: "application/vnd.google-apps.folder", parents: [parent] } });
    state.folders[pathKey] = f.id; return f.id;
  })();
  pending.set(pathKey, p); try { return await p; } finally { pending.delete(pathKey); }
}
async function folderFor(rel: string): Promise<string> {
  let parent = state.root!, key = "";
  for (const part of rel.split("/")) { key += "/" + part; parent = await folder(key, part, parent); }
  return parent;
}
const MIME: Record<string, string> = { ".pdf": "application/pdf", ".html": "text/html", ".htm": "text/html", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xls": "application/vnd.ms-excel", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".doc": "application/msword", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".tif": "image/tiff", ".tiff": "image/tiff", ".dwg": "application/acad", ".zip": "application/zip", ".txt": "text/plain", ".csv": "text/csv" };
async function upload(it: Item, parent: string) {
  const buf = fs.readFileSync(it.src); const mime = MIME[path.extname(it.src).toLowerCase()] ?? "application/octet-stream";
  const meta = { name: it.name, parents: [parent], description: `From the Ashoka app. Source record: ${it.rec}` };
  // resumable upload (works for every size)
  const auth0 = await auth.getAccessToken();
  for (let i = 1; ; i++) {
    try {
      const init = await auth.request<unknown>({ url: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", method: "POST", headers: { "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(buf.length) }, data: meta, responseType: "json" });
      const loc = (init.headers as any)["location"] ?? (init.headers as any).get?.("location");
      const done = await auth.request<{ id: string }>({ url: loc, method: "PUT", headers: { "Content-Type": mime }, data: buf, body: buf as any, responseType: "json" });
      return done.data.id;
    } catch (e: any) {
      const s = e.response?.status; if (i >= 5 || (s && s < 500 && s !== 429 && s !== 403)) throw e; await sleep(Math.min(60000, 2000 * 2 ** i));
    }
  }
}

async function main() {
  const items: Item[] = JSON.parse(fs.readFileSync(process.argv[2], "utf8")); const limit = process.argv[3] ? +process.argv[3] : Infinity;
  if (!state.root) { const r = await api<{ id: string }>({ url: "https://www.googleapis.com/drive/v3/files?fields=id", method: "POST", data: { name: ROOT_NAME, mimeType: "application/vnd.google-apps.folder" } }); state.root = r.id; save(); console.log("Made the main folder."); }
  const todo = items.filter((x) => !state.files[x.src.toLowerCase()]).slice(0, limit);
  console.log(`${items.length} in list, ${items.length - todo.length >= 0 ? Object.keys(state.files).length : 0} already uploaded, ${todo.length} to do now`);
  let i = 0, ok = 0, fail = 0; const t0 = Date.now();
  const worker = async () => {
    while (i < todo.length) {
      const it = todo[i++];
      try { const parent = await folderFor(it.folder); const id = await upload(it, parent); state.files[it.src.toLowerCase()] = { id, path: `${it.folder}/${it.name}`, size: fs.statSync(it.src).size }; delete state.failed[it.src.toLowerCase()]; ok++; }
      catch (e: any) { fail++; state.failed[it.src.toLowerCase()] = String(e.response?.data?.error?.message ?? e.message).slice(0, 200); }
      if ((ok + fail) % 100 === 0) { save(); const rate = (ok + fail) / ((Date.now() - t0) / 1000); console.log(`${ok + fail}/${todo.length}  ok ${ok}  failed ${fail}  ${rate.toFixed(1)}/s  ~${Math.round((todo.length - ok - fail) / Math.max(rate, 0.01) / 60)} min left`); }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker)); save();
  console.log(`DONE. uploaded ${ok}, failed ${fail}, total in Drive ${Object.keys(state.files).length}. Main folder id ${state.root}`);
}
main().then(() => process.exit(0)).catch((e) => { save(); console.error(e.response?.data ?? e); process.exit(1); });
