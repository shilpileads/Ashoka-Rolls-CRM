"use client";
import { useEffect, useState } from "react";

/** "Saved" in the corner of the screen, wherever you are on the page. It goes by itself after a few seconds, and the ?saved=1 in the address is dropped so a reload does not show it again. */
export default function SavedToast({ show, text = "Saved" }: { show: boolean; text?: string }) {
  const [on, setOn] = useState(show);
  useEffect(() => {
    if (!show) return;
    setOn(true);
    try { const u = new URL(window.location.href); if (u.searchParams.has("saved")) { u.searchParams.delete("saved"); u.hash = ""; window.history.replaceState(null, "", u.pathname + (u.search ? u.search : "")); } } catch { /* leave the address */ }
    const t = setTimeout(() => setOn(false), 5000);
    return () => clearTimeout(t);
  }, [show]);
  if (!on) return null;
  return (
    <div role="status" className="fixed right-5 top-5 z-[100] flex items-center gap-2 rounded-xl border border-emerald-400 bg-emerald-600 px-4 py-3 text-[15px] font-bold text-white shadow-lg">
      <span className="text-[18px] leading-none">✓</span> {text}
    </div>
  );
}
