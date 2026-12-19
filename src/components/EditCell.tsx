"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateEnquiryField } from "@/lib/editActions";

type Opt = { v: string; l: string };
interface Props {
  id: number; field: string; value: string | null; display?: string | null;
  kind?: "text" | "number" | "date" | "select"; options?: Opt[]; placeholder?: string; className?: string; width?: string;
}

/** Looks like plain text. Click to edit, Enter or click away to save, Esc to cancel. Selects save as soon as you pick. */
export default function EditCell({ id, field, value, display, kind = "text", options, placeholder = "—", className = "", width = "w-24" }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [err, setErr] = useState("");
  const done = useRef(false);

  const save = (v: string) =>
    start(async () => {
      const r = await updateEnquiryField(id, field, v);
      if (r?.error) { setErr(r.error); setDraft(value ?? ""); return; }
      setErr(""); router.refresh();
    });

  if (kind === "select") {
    return (
      <select
        value={value ?? ""} disabled={pending} title={err || undefined}
        onChange={(e) => save(e.target.value)}
        className={`${width} cursor-pointer rounded border border-transparent bg-transparent px-0.5 py-0.5 text-[10.5px] text-stone-900 hover:border-stone-300 hover:bg-white focus:border-stone-400 focus:bg-white ${pending ? "opacity-50" : ""} ${err ? "border-red-400" : ""} ${className}`}
      >
        {(value ?? "") === "" && <option value="">{placeholder}</option>}
        {options?.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
        {(value ?? "") !== "" && !options?.some((o) => o.v === value) && <option value={value!}>{value}</option>}
        {field === "sales_manager_id" && (value ?? "") !== "" && <option value="">— unassign</option>}
      </select>
    );
  }

  if (!editing) {
    return (
      <button
        type="button" title={err || "Click to edit"}
        onClick={() => { done.current = false; setDraft(value ?? ""); setEditing(true); }}
        className={`max-w-[16rem] truncate rounded border border-transparent px-0.5 py-0.5 text-left hover:border-stone-300 hover:bg-white ${err ? "border-red-400" : ""} ${pending ? "opacity-50" : ""} ${value ? "" : "text-stone-400"} ${className}`}
      >
        {display ?? (value || placeholder)}
      </button>
    );
  }
  return (
    <input
      autoFocus type={kind === "number" ? "text" : kind} inputMode={kind === "number" ? "decimal" : undefined}
      value={draft} onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") { done.current = true; setEditing(false); if (draft !== (value ?? "")) save(draft); }
        if (e.key === "Escape") { done.current = true; setEditing(false); }
      }}
      onBlur={() => { if (done.current) return; setEditing(false); if (draft !== (value ?? "")) save(draft); }}
      className={`${width} rounded border border-stone-500 bg-white px-1 py-0.5 text-[10.5px] text-stone-950 outline-none`}
    />
  );
}
