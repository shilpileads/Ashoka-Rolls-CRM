"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** A small "+" next to Files/drawing: pick one or more files and they are attached to this enquiry. */
export function AddFiles({ id }: { id: number }) {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function send(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setErr("");
    const fd = new FormData();
    fd.set("enquiry_id", String(id));
    Array.from(files).forEach((x) => fd.append("files", x));
    try {
      const r = await fetch("/api/enquiry-files", { method: "POST", body: fd });
      if (!r.ok) setErr("Could not save");
      else router.refresh();
    } catch { setErr("Could not save"); }
    setBusy(false);
    if (ref.current) ref.current.value = "";
  }
  return (
    <>
      <input ref={ref} type="file" multiple className="hidden" onChange={(e) => void send(e.target.files)} />
      <button type="button" title="Add drawings / files to this enquiry" disabled={busy} onClick={() => ref.current?.click()}
        className="ml-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-red-300 bg-red-50 text-[13px] font-bold leading-none text-red-700 hover:border-red-500 hover:bg-red-100">{busy ? "…" : "+"}</button>
      {err ? <span className="ml-1 text-[10px] text-red-700">{err}</span> : null}
    </>
  );
}
