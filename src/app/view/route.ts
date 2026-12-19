import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ADMIN_HOURS, COOKIE, VIEW_COOKIE, openOnThisPc, verifySession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** The admin switches between her own view and the team's view (?as=team or ?as=mine). */
export async function GET(req: Request) {
  const s = verifySession((await cookies()).get(COOKIE)?.value) ?? (openOnThisPc(req.headers) ? { role: "admin" } : null);
  const res = NextResponse.redirect(new URL(s ? "/desk" : "/login", `http://${req.headers.get("host")}`), 303);
  if (s?.role === "admin") {
    const team = new URL(req.url).searchParams.get("as") === "team";
    res.cookies.set(VIEW_COOKIE, team ? "entry" : "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: team ? ADMIN_HOURS * 3600 : 0 });
  }
  return res;
}
