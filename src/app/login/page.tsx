export const dynamic = "force-dynamic";

/** The sign-in page: a username and a password. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ err?: string; next?: string }> }) {
  const sp = await searchParams;
  const msg = sp.err === "wait" ? "Too many tries. Wait a minute and try again." : sp.err ? "That username or password is not right." : "";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-50 p-4">
      <form method="POST" action="/api/auth/login" className="w-full max-w-sm rounded-2xl border border-stone-300 bg-white p-6 shadow-[0_1px_3px_rgba(28,25,23,0.08)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.jpg" alt="Ashoka Rolls" className="mx-auto mb-4 h-auto w-40" />
        <h1 className="mb-4 text-center text-xl font-semibold text-stone-900">Sign in</h1>
        <input type="hidden" name="next" value={sp.next ?? ""} />
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Username</label>
        <input name="username" autoFocus autoComplete="username" required className="mb-3 w-full rounded-md border border-stone-300 px-3 py-2.5 text-[15px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500" />
        <label className="mb-1 block text-[12px] font-semibold text-stone-700">Password</label>
        <input name="password" type="password" autoComplete="current-password" required className="mb-4 w-full rounded-md border border-stone-300 px-3 py-2.5 text-[15px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500" />
        {msg ? <div className="mb-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{msg}</div> : null}
        <button className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-[15px] font-semibold text-white hover:bg-red-700">Sign in</button>
        <p className="mt-3 text-center text-[12px] text-stone-500">Forgotten your password? Ask Shilpi to set a new one.</p>
      </form>
    </div>
  );
}
