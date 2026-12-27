import { COOKIE } from "@/lib/auth";
import { redirectToPath } from "@/lib/redirect";

export const dynamic = "force-dynamic";

/** Sign out: the cookie is removed and the sign-in page is shown. */
export async function POST(req: Request) {
  const res = redirectToPath("/login", req);
  res.cookies.set(COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return res;
}
