import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { one, run } from "@/lib/db";
import { COOKIE, goodPassword, hashPassword, verifyPassword, verifySession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** A signed-in person changes their own password: the old one is asked for. */
export async function POST(req: Request) {
  const s = verifySession((await cookies()).get(COOKIE)?.value);
  const fd = await req.formData();
  const first = String(fd.get("first") ?? "") === "1";
  const back = (err: string) => NextResponse.redirect(new URL(`/account/password?${first ? "first=1&" : ""}err=${err}`, req.url), 303);
  if (!s) return NextResponse.redirect(new URL("/login", req.url), 303);
  const cur = String(fd.get("current") ?? ""), next = String(fd.get("next") ?? ""), again = String(fd.get("again") ?? "");
  const u = await one<{ password_hash: string | null }>("SELECT password_hash FROM app_users WHERE id=$1 AND active", [s.uid]);
  if (!u || !verifyPassword(cur, u.password_hash)) return back("current");
  if (!goodPassword(next)) return back("short");
  if (next !== again) return back("match");
  if (next === cur) return back("same");
  await run("UPDATE app_users SET password_hash=$2, must_change=false WHERE id=$1", [s.uid, hashPassword(next)]);
  return NextResponse.redirect(new URL("/desk?pw=1", req.url), 303);
}
