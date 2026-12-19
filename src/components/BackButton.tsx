"use client";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** The way back to the page before, at the top left of every page (not shown on the plain dashboard, where there is nothing before). */
export default function BackButton() {
  const router = useRouter();
  const path = usePathname();
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(!(path === "/" && !window.location.search)); }, [path]);
  if (!show) return null;
  return (
    <button
      type="button"
      data-back
      title="Back to the last page"
      onClick={() => { if (window.history.length > 1) router.back(); else router.push("/"); }}
      className="no-print mb-3 inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3 py-1 text-[12.5px] font-semibold text-stone-800 shadow-sm hover:border-red-500 hover:text-red-700"
    >
      <span aria-hidden className="text-[15px] leading-none">←</span> Back
    </button>
  );
}
