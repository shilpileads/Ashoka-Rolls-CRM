"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Shows that something is happening after a click on any link of the app: a bar across the top and a "Loading…" pill, until the new page has arrived.
 *  (A same-page change, like picking a number in the dashboard table, otherwise leaves the old screen unchanged for seconds.) */
export default function NavProgress() {
  const path = usePathname(), sp = useSearchParams();
  const key = `${path}?${sp.toString()}`;
  const [busy, setBusy] = useState(false);
  const last = useRef(key);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // the page arrived: the address changed
  useEffect(() => { if (last.current !== key) { last.current = key; setBusy(false); if (timer.current) clearTimeout(timer.current); } }, [key]);

  useEffect(() => {
    const onClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const a = (ev.target as HTMLElement | null)?.closest?.("a") as HTMLAnchorElement | null;
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      let u: URL; try { u = new URL(a.href); } catch { return; }
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname && u.search === location.search) return;     // the same address: nothing will load
      if (u.pathname.startsWith("/api/") || /\.(pdf|jpe?g|png|xlsx?|docx?)$/i.test(u.pathname)) return;
      setBusy(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setBusy(false), 90_000);                          // never stays on if something goes wrong
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  if (!busy) return null;
  return (
    <>
      <div className="fixed inset-x-0 top-0 z-[2147483000] h-1.5 overflow-hidden bg-red-100" role="progressbar" aria-label="Loading">
        <div className="h-full w-1/3 animate-[navbar_1.1s_ease-in-out_infinite] bg-red-600" />
      </div>
      <div className="fixed left-1/2 top-3 z-[2147483000] -translate-x-1/2 rounded-full border-2 border-black bg-white px-4 py-1.5 text-[13px] font-bold text-black shadow-lg">
        <span className="mr-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-red-600 border-t-transparent align-[-1px]" />Loading…
      </div>
      <style>{`@keyframes navbar{0%{margin-left:-35%}100%{margin-left:100%}}`}</style>
    </>
  );
}
