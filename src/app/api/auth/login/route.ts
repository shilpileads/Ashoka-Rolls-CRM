import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { COOKIE, hoursFor, safeNext, signSession, verifyPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

// a few wrong tries in a row lock that username for a minute (kept in memory: it is only to slow guessing down)
type G = typeof globalThis & { __loginTries?: Map<string, { n: number; until: number }> };
const g = globalThis as G;
const tries = (g.__loginTries ??= new Map());

export async function POST(req: Request) {
  const fd = await req.formData();
  const username = String(fd.get("username") ?? "").trim().toLowerCase().slice(0, 60);
  const password = String(fd.get("password") ?? "").slice(0, 200);
  const next = String(fd.get("next") ?? "");
  const back = (err: string) => NextResponse.redirect(new URL(`/login?err=${err}${next ? `&next=${encodeURIComponent(next)}` : ""}`, req.url), 303);
  const t = tries.get(username);
  if (t && t.until > Date.now()) return back("wait");
  const u = username ? await one<{ id: number; name: string; role: string; active: boolean; password_hash: string | null; must_change: boolean }>(
    "SELECT id, name, role, active, password_hash, must_change FROM app_users WHERE lower(username)=$1", [username]) : undefined;
  const ok = verifyPassword(password, u?.password_hash) && !!u && u.active;
  if (!ok) {
    const n = (t?.n ?? 0) + 1;
    tries.set(username, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
    if (n >= 5) tries.set(username, { n: 0, until: Date.now() + 60_000 });
    return back("1");
  }
  tries.delete(username);
  await run("UPDATE app_users SET last_login=now() WHERE id=$1", [u!.id]);
  const res = NextResponse.redirect(new URL(u!.must_change ? "/account/password?first=1" : safeNext(next), req.url), 303);
  res.cookies.set(COOKIE, signSession({ uid: u!.id, name: u!.name, role: u!.role }), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: hoursFor(u!.role) * 3600, secure: req.headers.get("x-forwarded-proto") === "https",
  });
  return res;
}
