import fs from "node:fs";
import path from "node:path";

/** The maintenance endpoints (/api/admin/*) let the person who looks after the app read or change data WITHOUT stopping the running app.
 *  They answer only to this PC (Host localhost / 127.0.0.1) AND only with the secret in data/admin.token. Anyone else on the network gets nothing. */
const TOKEN_PATH = path.resolve(process.cwd(), "..", "data", "admin.token");

export function adminOk(req: Request): boolean {
  const host = (req.headers.get("host") ?? "").toLowerCase();
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return false;
  let tok = ""; try { tok = fs.readFileSync(TOKEN_PATH, "utf8").trim(); } catch { return false; }
  const given = req.headers.get("x-admin-token") ?? "";
  return tok.length >= 24 && given.length === tok.length && given === tok;
}
