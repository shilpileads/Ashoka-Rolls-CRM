"use client";
import { useEffect, useRef, useState } from "react";

const btn = "rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[12px] font-semibold text-stone-900 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40";

/** One simple row of buttons above a list of mails: Select all, Clear all, Delete selected, Delete all. Lives inside the list's <form>. */
export default function BulkBar({ total, deleteAction }: { total: number; deleteAction: (f: FormData) => void | Promise<void> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(0);

  const boxes = () => Array.from(ref.current?.closest("form")?.querySelectorAll<HTMLInputElement>('input[name="pick"]') ?? []);
  const recount = () => setPicked(boxes().filter((b) => b.checked).length);
  useEffect(() => {
    const form = ref.current?.closest("form");
    form?.addEventListener("change", recount);
    return () => form?.removeEventListener("change", recount);
  }, []);
  const setAll = (v: boolean) => { boxes().forEach((b) => { b.checked = v; }); recount(); };

  return (
    <div ref={ref} className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-stone-100 px-2.5 py-1.5">
      <button type="button" className={btn} onClick={() => setAll(true)}>Select all</button>
      <button type="button" className={btn} onClick={() => setAll(false)}>Clear all</button>
      <span className="text-[12px] text-stone-600">{picked} ticked</span>
      <button formAction={deleteAction} disabled={picked === 0} className={`${btn} border-red-200 text-red-700 hover:bg-red-50`}>Delete selected</button>
      <button formAction={deleteAction} name="all" value="1" className={`${btn} ml-auto border-red-200 text-red-700 hover:bg-red-50`}
        onClick={(e) => { if (!window.confirm(`Delete all ${total} mails shown here? None of them will become an enquiry.`)) e.preventDefault(); }}>Delete all {total}</button>
    </div>
  );
}
