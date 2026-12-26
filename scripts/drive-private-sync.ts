// Puts the app's "secrets" folder and the useful part of its "data" folder into the Drive CODE folder (marketing@):
//   <code folder>/secrets/...            every file in C:\AshokaRolls\secrets, as it is
//   <code folder>/data/...               the settings / state / undo / csv files directly in C:\AshokaRolls\data (not logs, not the huge folders)
//   <code folder>/data/database-backup-latest.zip   the newest clean daily database backup (data\backups\daily\YYYY-MM-DD), re-sent only when a newer one exists
// Not sent: data\attachments (already in Drive under each company), data\mail, old pgdata copies, logs.
//   npx tsx scripts/drive-private-sync.ts
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { OAuth2Client } from "google-auth-library";

const BASE = "C:/AshokaRolls";
const CODE_STATE = `${BASE}/data/drive-code-state.json`;
const STATE = `${BASE}/data/drive-private-state.json`;
interface State { folders: Record<string, string>; files: Record<string, { id: string; sha: string }>; dbDate?: string }
const state: State = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { folders: {}, files: {} };
const save = () => { fs.writeFileSync(STATE + ".tmp", JSON.stringify(state)); fs.renameSync(STATE + ".tmp", STATE); };
const root = (JSON.parse(fs.readFileSync(CODE_STATE, "utf8")) as { root?: string }).root;
if (!root) throw new Error("The code folder does not exist in Drive yet: run scripts/drive-code-sync.ts first.");

const j = JSON.parse(fs.readFileSync(`${BASE}/secrets/google-oauth-drive.json`, "utf8"));
const auth = new OAuth2Client(j.client_id, j.client_secret); auth.setCredentials({ refresh_token: j.refresh_token });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api<T>(opts: Parameters<OAuth2Client["request"]>[0]): Promise<T> {
  for (let i = 1; ; i++) { try { return (await auth.request<T>(opts)).data; } catch (e: any) { const s = e.response?.status; if (i >= 5 || (s && s < 500 && s !== 429 && s !== 403)) throw e; await sleep(Math.min(30000, 1500 * 2 ** i)); } }
}
async function folder(name: string): Promise<string> {
  if (state.folders[name]) return state.folders[name];
  const q = encodeURIComponent(`'${root}' in parents and name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const f = await api<{ files: { id: string }[] }>({ url: `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)` });
  const id = f.files[0]?.id ?? (await api<{ id: string }>({ url: "https://www.googleapis.com/drive/v3/files?fields=id", method: "POST", data: { name, mimeType: "application/vnd.google-apps.folder", parents: [root] } })).id;
  state.folders[name] = id; save(); return id;
}
const MIME = (n: string) => (/\.json$/i.test(n) ? "application/json" : /\.zip$/i.test(n) ? "application/zip" : /\.(xlsx)$/i.test(n) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : /\.(png)$/i.test(n) ? "image/png" : /\.(jpe?g)$/i.test(n) ? "image/jpeg" : "application/octet-stream");

async function req<T>(o: Parameters<OAuth2Client["request"]>[0]) {
  for (let t = 1; ; t++) { try { return await auth.request<T>({ ...o, validateStatus: () => true }); } catch (e: any) { if (t >= 6) throw e; console.log("connection dropped, trying again", t); await sleep(3000 * t); } }
}

/** one file in one go (small files) or as a resumable upload in 8 MiB pieces (big ones); `existing` replaces that Drive file's content */
async function put(parentName: string, rel: string, abs: string, existing?: string): Promise<string> {
  const name = path.basename(rel), size = fs.statSync(abs).size, parent = await folder(parentName);
  const init = await req<unknown>({
    url: existing ? `https://www.googleapis.com/upload/drive/v3/files/${existing}?uploadType=resumable&fields=id` : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id",
    method: existing ? "PATCH" : "POST", headers: { "X-Upload-Content-Type": MIME(name), "X-Upload-Content-Length": String(size) },
    data: existing ? {} : { name, parents: [parent] } });
  const h = init.headers as unknown as { get?: (k: string) => string | null } & Record<string, string>;
  const loc = String((typeof h.get === "function" ? h.get("location") : null) ?? h["location"] ?? "");
  if (init.status >= 400 || !loc) throw new Error(`could not start the upload of ${rel}: ${init.status}`);
  const fd = fs.openSync(abs, "r"); const PIECE = 8 * 1024 * 1024;
  try {
    if (size === 0) { const r = await req<{ id: string }>({ url: loc, method: "PUT", headers: { "Content-Length": "0" } }); return r.data.id ?? existing!; }
    for (let off = 0; off < size; ) {
      const len = Math.min(PIECE, size - off), buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, off);
      let done = false;
      for (let t = 1; !done; t++) {
        const r = await req<{ id?: string }>({ url: loc, method: "PUT", headers: { "Content-Range": `bytes ${off}-${off + len - 1}/${size}`, "Content-Type": MIME(name) }, data: buf, body: buf as never });
        if (r.status === 308 || r.status === 200 || r.status === 201) { done = true; if (r.status !== 308 && r.data?.id) return r.data.id; }
        else if (t >= 5) throw new Error(`upload of ${rel} failed: ${r.status}`); else await sleep(2000 * t);
      }
      off += len;
    }
  } finally { fs.closeSync(fd); }
  return existing ?? (() => { throw new Error("no id returned for " + rel); })();
}

const sha = (abs: string) => crypto.createHash("sha1").update(fs.readFileSync(abs)).digest("hex");
async function sync(parent: string, files: { rel: string; abs: string }[]) {
  let up = 0, same = 0, bad = 0;
  for (const f of files) {
    const s = sha(f.abs);
    if (state.files[f.rel]?.sha === s) { same++; continue; }
    try { const id = await put(parent, f.rel, f.abs, state.files[f.rel]?.id); state.files[f.rel] = { id, sha: s }; up++; save(); } catch (e: any) { bad++; console.log("failed:", f.rel, String(e.message).slice(0, 120)); }
  }
  console.log(`${parent}: ${up} sent, ${same} unchanged, ${bad} failed`);
}

async function main() {
  const sec = fs.readdirSync(`${BASE}/secrets`, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => ({ rel: `secrets/${e.name}`, abs: `${BASE}/secrets/${e.name}` }));
  await sync("secrets", sec);
  const data = fs.readdirSync(`${BASE}/data`, { withFileTypes: true }).filter((e) => e.isFile() && !/\.(log|tmp)$/i.test(e.name) && !/^drive-(private|code)-state/.test(e.name) && fs.statSync(`${BASE}/data/${e.name}`).size < 200_000_000)
    .map((e) => ({ rel: `data/${e.name}`, abs: `${BASE}/data/${e.name}` }));
  await sync("data", data);
  // the newest clean daily database backup, as one zip, only when it is newer than the one already in Drive
  const dir = `${BASE}/data/backups/daily`;
  const days = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && fs.existsSync(`${dir}/${d}/PG_VERSION`)).sort() : [];
  const latest = days[days.length - 1];
  if (!latest) console.log("no clean daily database backup found");
  else if (state.dbDate === latest) console.log("database backup already in Drive:", latest);
  else {
    const tmpDir = `${BASE}/work/private-sync`; fs.mkdirSync(tmpDir, { recursive: true });
    const zip = `${tmpDir}/database-backup-latest.zip`;
    const mark = `${tmpDir}/zip-of-${latest}.ok`;
    if (!(fs.existsSync(zip) && fs.existsSync(mark))) { if (fs.existsSync(zip)) fs.unlinkSync(zip); console.log("zipping database backup", latest, "...");
    execFileSync("C:/Windows/System32/tar.exe", ["-a", "-c", "-f", zip, "-C", `${dir}/${latest}`, "."], { stdio: "inherit" }); fs.writeFileSync(mark, "ok"); }
    console.log("zip size MB:", Math.round(fs.statSync(zip).size / 1048576), "sending...");
    const id = await put("data", "data/database-backup-latest.zip", zip, state.files["data/database-backup-latest.zip"]?.id);
    state.files["data/database-backup-latest.zip"] = { id, sha: latest }; state.dbDate = latest; save();
    const info = `${tmpDir}/database-backup-latest-INFO.txt`;
    fs.writeFileSync(info, `database-backup-latest.zip is a copy of the Ashoka Rolls database (the data\\pgdata folder) as it was on ${latest} (taken while the app was stopped, so it is complete).\r\nTo restore: stop the app, unzip into an empty folder, and point PGDATA_DIR at it (or replace data\\pgdata).\r\nRefreshed automatically when a newer daily backup exists. Sent at ${new Date().toISOString()}.\r\n`);
    const iid = await put("data", "data/database-backup-latest-INFO.txt", info, state.files["data/database-backup-latest-INFO.txt"]?.id);
    state.files["data/database-backup-latest-INFO.txt"] = { id: iid, sha: latest + "-" + Date.now() }; save();
    fs.unlinkSync(zip); try { fs.unlinkSync(mark); } catch { /* none */ } console.log("database backup sent:", latest);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.log("ERR", String(e.message ?? e).slice(0, 300)); process.exit(1); });
