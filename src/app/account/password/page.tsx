import { actingUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const box = "mb-3 w-full rounded-md border border-stone-300 px-3 py-2.5 text-[15px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const MSG: Record<string, string> = { current: "The password you typed as the current one is not right.", short: "The new password must be at least 8 characters.", match: "The two new passwords are not the same.", same: "The new password must be different from the old one." };

/** Change your own password. The first time someone signs in with the password they were given, this page comes first. */
export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ err?: string; first?: string }> }) {
  const sp = await searchParams;
  const { me, signedIn } = await actingUser();
  if (!signedIn) return <div className="mx-auto max-w-md rounded-xl border border-stone-300 bg-white p-5 text-[14px] text-stone-700">You are using this PC without signing in, so there is no password to change here. People who sign in change theirs from this page.</div>;
  return (
    <form method="POST" action="/api/auth/password" className="mx-auto max-w-md rounded-2xl border border-stone-300 bg-white p-6">
      <h1 className="mb-1 text-xl font-semibold text-stone-900">{sp.first ? "Choose your own password" : "Change your password"}</h1>
      <p className="mb-4 text-[13.5px] text-stone-600">{sp.first ? `Welcome, ${me?.name}. The password you were given is only for the first time: choose one only you know.` : "Use at least 8 characters."}</p>
      <input type="hidden" name="first" value={sp.first ? "1" : ""} />
      <label className="mb-1 block text-[12px] font-semibold text-stone-700">{sp.first ? "The password you were given" : "Current password"}</label>
      <input name="current" type="password" autoComplete="current-password" required className={box} />
      <label className="mb-1 block text-[12px] font-semibold text-stone-700">New password</label>
      <input name="next" type="password" autoComplete="new-password" required minLength={8} className={box} />
      <label className="mb-1 block text-[12px] font-semibold text-stone-700">New password again</label>
      <input name="again" type="password" autoComplete="new-password" required minLength={8} className={box} />
      {sp.err ? <div className="mb-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{MSG[sp.err] ?? "Could not change it."}</div> : null}
      <button className="rounded-lg bg-red-600 px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-red-700">Save the new password</button>
    </form>
  );
}
