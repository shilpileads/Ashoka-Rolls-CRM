import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, VIEW_COOKIE, entryAllowed, openOnThisPc, shareKeyOk, verifySession } from "./lib/auth";

// Everything is behind sign-in except the sign-in page and the first-time setup (which needs its own key). The MD's share gatekeeper carries a key of its own.
const OPEN = [/^\/enter$/, /^\/view$/, /^\/login(\/|$)/, /^\/setup(\/|$)/, /^\/api\/auth(\/|$)/, /^\/api\/admin\/sql$/];   // /api/admin/sql has its own key

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === "/login" && openOnThisPc(req.headers)) { const url = req.nextUrl.clone(); url.pathname = "/desk"; url.search = ""; return NextResponse.redirect(url); }
  if (OPEN.some((rx) => rx.test(pathname))) return NextResponse.next();
  const isApi = pathname.startsWith("/api/");
  const s = verifySession(req.cookies.get(COOKIE)?.value) ?? (openOnThisPc(req.headers) ? { role: "admin" } : null);
  if (s) {
    const asTeam = s.role === "admin" && req.cookies.get(VIEW_COOKIE)?.value === "entry";   // the admin looking at the team's view
    if ((s.role === "entry" || asTeam) && !entryAllowed(pathname)) {
      if (isApi) return NextResponse.json({ error: "Your login does not open this." }, { status: 403 });
      const url = req.nextUrl.clone(); url.pathname = "/desk"; url.search = ""; return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }
  if (shareKeyOk(req.headers)) return NextResponse.next();
  if (isApi) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = "/login"; url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo.jpg|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|css|js|html|map|woff2?)$).*)"],
};
