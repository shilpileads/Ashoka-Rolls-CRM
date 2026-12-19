import { redirect } from "next/navigation";
import { query, one } from "@/lib/db";
import { setupKey } from "@/lib/auth";
import { firstLogin } from "@/lib/peopleActions";

export const dynamic = "force-dynamic";

const inp = "mb-3 w-full rounded-md border border-stone-300 px-3 py-2.5 text-[15px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";

/** First time only: the admin makes her own login. It opens only with the one-time key kept in data/setup.key, and only while nobody has a login yet. */
export default async function Setup({ searchParams }: { searchParams: Promise<{ key?: string; err?: string }> }) {
  const sp = await searchParams;
  if (!sp.key || sp.key !== setupKey()) redirect("/login");
  if (await one("SELECT 1 FROM app_users WHERE username IS NOT NULL LIMIT 1")) redirect("/login");
  const admins = await query<{ id: number; name: string }>("SELECT id, name FROM app_users WHERE role='admin' AND active ORDER BY id");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-50 p-4">
      <form action={firstLogin} className="w-full max-w-sm rounded-2xl border border-stone-300 bg-white p-6 shadow-[0_1px_3px_rgba(28,25,23,0.08)]">
        <h1 className="mb-1 text-center text-xl font-semibold text-stone-900">Make the admin login</h1>
        <p className="mb-4 text-center text-[13px] text-stone-600">Done once. After this, everyone signs in; the People page adds the rest.</p>
        <input type="hidden" name="key" value={sp.key} />
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Who is this</label>
        <select name="id" className={inp}>{admins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Username (letters or numbers, no spaces)</label>
        <input name="username" required autoComplete="username" className={inp} />
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Password (at least 8 characters)</label>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" className={inp} />
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Password again</label>
        <input name="again" type="password" required minLength={8} autoComplete="new-password" className={inp} />
        {sp.err ? <div className="mb-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{sp.err}</div> : null}
        <button className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-[15px] font-semibold text-white hover:bg-red-700">Make the login</button>
      </form>
    </div>
  );
}
