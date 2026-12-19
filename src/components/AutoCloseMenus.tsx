"use client";
import { useEffect } from "react";

/** The little menus in the tracker (header filters, "more" lists, delete confirmations) close by themselves when you click anywhere else or press Esc; opening one closes the others. */
export default function AutoCloseMenus({ scope = "#tracker-table" }: { scope?: string }) {
  useEffect(() => {
    const open = () => Array.from(document.querySelectorAll<HTMLDetailsElement>(`${scope} details[open]`));
    const onClick = (e: MouseEvent) => { const t = e.target as Node | null; for (const d of open()) if (!t || !d.contains(t)) d.open = false; };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") for (const d of open()) d.open = false; };
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey); };
  }, [scope]);
  return null;
}
