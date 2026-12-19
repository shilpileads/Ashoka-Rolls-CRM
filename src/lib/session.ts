import { cookies, headers } from "next/headers";
import { listUsers } from "./data";
import { COOKIE, VIEW_COOKIE, openOnThisPc, shareKeyOk, verifySession } from "./auth";

/**
 * Who is using the app: the person who signed in. Without signing in only the MD's share gatekeeper (it carries a key) gets in, as the first user; everyone else
 * never reaches here: they are sent to /login (see proxy.ts).
 */
export async function actingUser() {
  const users = await listUsers();
  const store = await cookies();
  const s = verifySession(store.get(COOKIE)?.value);
  const open = openOnThisPc(await headers());   // sign-in switched off on this PC: the admin, without signing in
  if (s || open) {
    const me = (s ? users.find((u) => u.id === s.uid) : undefined) ?? (open ? users.find((u) => u.role === "admin" && /shilpi/i.test(u.name)) ?? users.find((u) => u.role === "admin") : undefined);
    if (me) {
      const preview = me.role === "admin" && store.get(VIEW_COOKIE)?.value === "entry";   // everything then behaves as for a data entry person
      return { users, me: (preview ? { ...me, role: "entry" } : me) as (typeof users)[number] | undefined, signedIn: true, preview };
    }
  }
  const h = await headers();
  if (shareKeyOk(h)) {
    const id = parseInt(store.get("uid")?.value ?? "", 10);
    return { users, me: (users.find((u) => u.id === id) ?? users[0]) as (typeof users)[number] | undefined, signedIn: false, preview: false };
  }
  return { users, me: undefined as (typeof users)[number] | undefined, signedIn: false, preview: false };
}
