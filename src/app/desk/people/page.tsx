import { redirect } from "next/navigation";
import { query } from "@/lib/db";
import { actingUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/auth";
import { addPerson, resetPassword, setActive, setRole } from "@/lib/peopleActions";
import PasswordField from "@/components/PasswordField";
import { Crumbs } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

const inp = "rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[13.5px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-red-400 hover:text-red-700";
const ROLES = ["entry", "sales", "md", "admin"];

/** Who can sign in, and what each person does. Only the admin sees this page. */
export default async function People({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const { me } = await actingUser();
  if (me?.role !== "admin") redirect("/desk");
  const rows = await query<{ id: number; name: string; role: string; active: boolean; username: string | null; last_login: string | null; must_change: boolean }>(
    "SELECT id, name, role, active, username, to_char(last_login AT TIME ZONE 'Asia/Kolkata','DD-MM-YYYY HH24:MI') AS last_login, must_change FROM app_users ORDER BY active DESC, (username IS NULL), id");
  return (
    <>
      <Crumbs items={[{ label: "Home", href: "/desk" }, { label: "People" }]} />
      <div className="mx-auto mb-4 mt-2 max-w-5xl"><h1 className="text-2xl font-semibold tracking-tight text-stone-900">People</h1>
        <p className="mt-1 text-[13.5px] text-stone-600">Each person signs in with their own username and password. You give a temporary password; they are asked to choose their own the first time. This PC keeps opening without signing in, as admin.</p></div>
      {sp.ok ? <div className="mx-auto mb-3 max-w-5xl rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[13.5px] font-medium text-emerald-900">{sp.ok}</div> : null}
      {sp.err ? <div className="mx-auto mb-3 max-w-5xl rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-[13.5px] font-medium text-red-800">{sp.err}</div> : null}

      <div className="mx-auto mb-6 max-w-5xl rounded-2xl border border-stone-300 bg-white p-4">
        <div className="mb-2 text-[15px] font-semibold text-stone-900">Add a person</div>
        <form action={addPerson} className="flex flex-wrap items-center gap-2">
          <input name="name" placeholder="Full name" required className={`${inp} w-48`} />
          <input name="username" placeholder="Username (e.g. rahul)" required className={`${inp} w-44`} autoComplete="off" />
          <select name="role" defaultValue="entry" className={inp}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          <PasswordField className={`${inp} w-44`} />
          <button className="rounded-md bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700">Add</button>
        </form>
        <p className="mt-2 text-[12.5px] text-stone-600">Data entry: all the folders to record transactions; no approvals, costing, mail or tools. Sales manager and MD get their own views later.</p>
      </div>

      <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-stone-300 bg-white">
        {rows.map((u) => (
          <div key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-stone-200 px-4 py-3 last:border-0 ${u.active ? "" : "bg-stone-50 opacity-70"}`}>
            <div className="min-w-[11rem]">
              <div className="text-[14.5px] font-semibold text-stone-900">{u.name}{u.active ? "" : " (off)"}</div>
              <div className="text-[12.5px] text-stone-600">{u.username ? <>Username <b>{u.username}</b>{u.must_change ? " · has not chosen a password yet" : ""}{u.last_login ? ` · last in ${u.last_login}` : " · never signed in"}</> : "No login yet"}</div>
            </div>
            <form action={setRole} className="flex items-center gap-1.5">
              <input type="hidden" name="id" value={u.id} />
              <select name="role" defaultValue={u.role} className={inp}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
              <button className={btn}>Set</button>
            </form>
            <form action={u.username ? resetPassword : addPerson} className="flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="id" value={u.id} />
              {u.username ? null : <input name="username" placeholder="Username" required className={`${inp} w-32`} autoComplete="off" />}
              {u.username ? null : <input type="hidden" name="role" value={u.role} />}
              <PasswordField className={`${inp} w-36`} />
              <button className={btn}>{u.username ? "Reset password" : "Give a login"}</button>
            </form>
            <form action={setActive} className="ml-auto">
              <input type="hidden" name="id" value={u.id} /><input type="hidden" name="on" value={u.active ? "0" : "1"} />
              <button className={btn}>{u.active ? "Switch off" : "Switch on"}</button>
            </form>
          </div>
        ))}
      </div>
    </>
  );
}
