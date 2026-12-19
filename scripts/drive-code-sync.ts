// Keeps a clean copy of the app's CODE in Google Drive (marketing@) in the folder "ASHOKA ROLLS -ERP/CRM-CODE".
// Sends only what changed since last time (compared by content), and moves files that were removed to the Drive bin.
// Never sends: keys/secrets/.env files, the database, uploaded documents, mail, backups, logs, build folders, node_modules,
// one-off scripts starting with "_", or any file in which a key or password is found.
//   npx tsx scripts/drive-code-sync.ts
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";

const BASE = "C:/AshokaRolls";
const ROOT_NAME = "ASHOKA ROLLS -ERP/CRM-CODE";
const STATE = `${BASE}/data/drive-code-state.json`;
interface State { root?: string; folders: Record<string, string>; files: Record<string, { id: string; sha: string }> }
const state: State = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : { folders: {}, files: {} };
const save = () => { fs.writeFileSync(STATE + ".tmp", JSON.stringify(state)); fs.renameSync(STATE + ".tmp", STATE); };

const OK_EXT = /\.(ts|tsx|js|mjs|cjs|json|css|md|ps1|svg|png|jpg|jpeg|ico|txt|sql|html)$/i;
const SKIP_NAME = /(^|\/)(\.env|\.git|node_modules|\.next|\.next-b|out|build|coverage|data|secrets)(\/|$)|\.env|secret|credential|\.pem$|\.key$|\.log$|tsbuildinfo$|(^|\/)_[^/]*$/i;
const SECRET = /AIza[0-9A-Za-z_-]{20}|sk-ant-|GOCSPX|BEGIN (RSA |EC )?PRIVATE KEY|"refresh_token"\s*:\s*"[0-9]|xox[bp]-|ghp_[A-Za-z0-9]{20}|password\s*[:=]\s*["'][^"']{6,}/i;

function collect(): { rel: string; abs: string }[] {
  const out: { rel: string; abs: string }[] = [];
  const walk = (absDir: string, relDir: string) => {
    for (const e of fs.readdirSync(absDir, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name, abs = `${absDir}/${e.name}`;
      if (SKIP_NAME.test(rel)) continue;
      if (e.isDirectory()) walk(abs, rel); else if (OK_EXT.test(e.name) && fs.statSync(abs).size < 5_000_000) out.push({ rel, abs });
    }
  };
  for (const d of ["app/src", "app/scripts", "app/public", "docs"]) if (fs.existsSync(`${BASE}/${d}`)) walk(`${BASE}/${d}`, d);
  for (const f of ["app/package.json", "app/package-lock.json", "app/next.config.ts", "app/tsconfig.json", "app/eslint.config.mjs", "app/next-env.d.ts", "app/AGENTS.md", "app/README.md", "README.md", "deploy.ps1", "start-app.ps1", "watchdog.ps1", "backup-daily.ps1"]) if (fs.existsSync(`${BASE}/${f}`)) out.push({ rel: f, abs: `${BASE}/${f}` });
  return out;
}

const j = JSON.parse(fs.readFileSync(`${BASE}/secrets/google-oauth-drive.json`, "utf8"));
const auth = new OAuth2Client(j.client_id, j.client_secret); auth.setCredentials({ refresh_token: j.refresh_token });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api<T>(opts: Parameters<OAuth2Client["request"]>[0]): Promise<T> {
  for (let i = 1; ; i++) { try { return (await auth.request<T>(opts)).data; } catch (e: any) { const s = e.response?.status; if (i >= 5 || (s && s < 500 && s !== 429 && s !== 403)) throw e; await sleep(Math.min(30000, 1500 * 2 ** i)); } }
}
const pending = new Map<string, Promise<string>>();
async function folderFor(rel: string): Promise<string> {
  let parent = state.root!, key = "";
  for (const part of rel.split("/")) {
    key += "/" + part;
    if (state.folders[key]) { parent = state.folders[key]; continue; }
    let p = pending.get(key); const par = parent;
    if (!p) { p = api<{ id: string }>({ url: "https://www.googleapis.com/drive/v3/files?fields=id", method: "POST", data: { name: part, mimeType: "application/vnd.google-apps.folder", parents: [par] } }).then((f) => (state.folders[key] = f.id)); pending.set(key, p); }
    parent = await p; pending.delete(key);
  }
  return parent;
}
const MIME = (n: string) => (/\.(png)$/i.test(n) ? "image/png" : /\.(jpe?g)$/i.test(n) ? "image/jpeg" : /\.svg$/i.test(n) ? "image/svg+xml" : "text/plain");
async function put(rel: string, buf: Buffer, existing?: string): Promise<string> {
  const name = path.basename(rel);
  if (existing) { await api({ url: `https://www.googleapis.com/upload/drive/v3/files/${existing}?uploadType=media&fields=id`, method: "PATCH", headers: { "Content-Type": MIME(name) }, data: buf, body: buf as any }); return existing; }
  const parent = await folderFor(path.dirname(rel) === "." ? "" : path.dirname(rel).replace(/\\/g, "/"));
  const boundary = "b" + crypto.randomBytes(8).toString("hex");
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${boundary}\r\nContent-Type: ${MIME(name)}\r\n\r\n`);
  const body = Buffer.concat([head, buf, Buffer.from(`\r\n--${boundary}--`)]);
  const r = await api<{ id: string }>({ url: "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, data: body, body: body as any });
  return r.id;
}

async function main() {
  if (!state.root) { const r = await api<{ id: string }>({ url: "https://www.googleapis.com/drive/v3/files?fields=id", method: "POST", data: { name: ROOT_NAME, mimeType: "application/vnd.google-apps.folder" } }); state.root = r.id; save(); }
  const files = collect(); const seen = new Set<string>(); const todo: { rel: string; buf: Buffer; sha: string }[] = []; let flagged = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f.abs);
    if (!/\.(png|jpe?g|ico)$/i.test(f.rel) && !f.rel.endsWith("drive-code-sync.ts") && SECRET.test(buf.toString("utf8"))) { flagged++; console.log("kept back (looks like it holds a key or password):", f.rel); continue; }
    seen.add(f.rel); const sha = crypto.createHash("sha1").update(buf).digest("hex");
    if (state.files[f.rel]?.sha !== sha) todo.push({ rel: f.rel, buf, sha });
  }
  // a short how-to for the tech team
  const readme = Buffer.from(`ASHOKA ROLLS ERP/CRM - CODE\r\n\r\nThis folder is a live copy of the app code, refreshed automatically every hour when something changed (last refresh: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC).\r\nNot included on purpose: the database, uploaded documents and mail, backups, node_modules/.next build folders and ALL keys and passwords.\r\n\r\nTo run: copy the app folder, run "npm install", create app/.env.local with the settings and Google key files (sent separately by Shilpi), then "npm run build" and "npm start". Database: PGlite files in data/pgdata (set PGDATA_DIR). The Google key files go in a "secrets" folder next to "app".\r\n`);
  const rsha = crypto.createHash("sha1").update(readme.toString().replace(/last refresh:[^)]*/, "")).digest("hex");
  if (state.files["READ-ME-FIRST.txt"]?.sha !== rsha) todo.push({ rel: "READ-ME-FIRST.txt", buf: readme, sha: rsha }); seen.add("READ-ME-FIRST.txt");
  let i = 0, up = 0, bad = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < todo.length) { const t = todo[i++]; try { const id = await put(t.rel, t.buf, state.files[t.rel]?.id); state.files[t.rel] = { id, sha: t.sha }; up++; } catch (e: any) { bad++; console.log("failed:", t.rel, e.response?.data?.error?.message ?? e.message); } } }));
  let removed = 0;
  for (const [rel, v] of Object.entries(state.files)) if (!seen.has(rel)) { try { await api({ url: `https://www.googleapis.com/drive/v3/files/${v.id}`, method: "PATCH", data: { trashed: true } }); delete state.files[rel]; removed++; } catch { /* try again next time */ } }
  save();
  console.log(`${new Date().toISOString().slice(0, 16)} code sync: ${files.length} files checked, ${up} sent, ${removed} removed, ${bad} failed, ${flagged} kept back. Folder id ${state.root}`);
}
main().then(() => process.exit(0)).catch((e) => { save(); console.error(e.response?.data ?? e.message); process.exit(1); });
