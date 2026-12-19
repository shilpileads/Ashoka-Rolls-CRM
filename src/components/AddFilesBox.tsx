"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

const sel = "rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";

/** Add any file to a transaction, saying what it is (a drawing, a photo, a message, any paper). It is kept and listed under Documents. */
export default function AddFilesBox({ enquiryId, fixedKind, label }: { enquiryId: number; fixedKind?: string; label?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [kind0, setKind] = useState("other"), [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const kind = fixedKind ?? kind0;
  const go = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const fd = new FormData(); fd.append("enquiry_id", String(enquiryId)); fd.append("kind", kind);
      for (const f of Array.from(files)) fd.append("files", f);
      const j = await (await fetch("/api/enquiry-files", { method: "POST", body: fd })).json();
      if (j.error) throw new Error(j.error);
      setMsg(`Added: ${(j.added as string[]).join(", ")}`); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not add the file."); }
    setBusy(false); if (ref.current) ref.current.value = "";
  };
  // one kind fixed (the drawings button): just the button and what happened, nothing to choose
  if (fixedKind) return (
    <div className="text-[13px]">
      <input ref={ref} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.tif,.tiff,.dwg,.dxf,.webp" className="hidden" onChange={(e) => void go(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="whitespace-nowrap rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy ? "Uploading..." : label ?? "Upload file(s)"}</button>
      {msg ? <span className="ml-2 font-semibold text-emerald-800">{msg}</span> : null}
      {err ? <span className="ml-2 font-semibold text-red-800">{err}</span> : null}
    </div>
  );
  return (
    <div className="mt-3 rounded-lg border border-dashed border-stone-400 p-3 text-[13px]">
      <div className="mb-2 font-semibold text-stone-800">Add a file to this transaction</div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={kind0} onChange={(e) => setKind(e.target.value)} className={sel}>
          <option value="drawing">Drawing</option><option value="enquiry">Enquiry / client message</option><option value="quote">Quotation</option><option value="po">PO</option>
          <option value="challan">Challan</option><option value="pi">PI</option><option value="invoice">Invoice</option><option value="other">Other</option>
        </select>
        <input ref={ref} type="file" multiple className="hidden" onChange={(e) => void go(e.target.files)} />
        <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy ? "Adding..." : "Choose file(s)"}</button>
      </div>
      <div className="mt-1.5 text-[12px] text-stone-600">For a challan, PO, PI or quotation, use its own Upload button: it reads the paper and fills in the details. This is for anything else, or a paper you only want to keep.</div>
      {msg ? <div className="mt-1.5 font-semibold text-emerald-800">{msg}</div> : null}
      {err ? <div className="mt-1.5 font-semibold text-red-800">{err}</div> : null}
    </div>
  );
}
