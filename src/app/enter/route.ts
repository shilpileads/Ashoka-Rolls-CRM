import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { ADMIN_HOURS, COOKIE, VIEW_COOKIE, pcKey, signSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** The two icons on the admin's Desktop: ?key=<this PC's key> signs the admin in on this PC without typing; &as=team opens the team's view instead of her own. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  const there = (path: string) => NextResponse.redirect(new URL(path, `http://${req.headers.get("host")}`), 303);
  if (u.searchParams.get("key") !== pcKey() || !["localhost", "127.0.0.1", "[::1]"].includes(host)) return there("/login");
  const me = await one<{ id: number; name: string; role: string }>("SELECT id, name, role FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'shilpi%') DESC, id LIMIT 1");
  if (!me) return there("/login");
  const res = there("/desk");
  res.cookies.set(COOKIE, signSession({ uid: me.id, name: me.name, role: me.role }), { httpOnly: true, sameSite: "lax", path: "/", maxAge: ADMIN_HOURS * 3600 });
  res.cookies.set(VIEW_COOKIE, u.searchParams.get("as") === "team" ? "entry" : "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: u.searchParams.get("as") === "team" ? ADMIN_HOURS * 3600 : 0 });
  return res;
}
