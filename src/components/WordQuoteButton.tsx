"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

const ACT_BTN = "inline-flex items-center gap-0.5 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:border-red-500 hover:bg-red-100";

/** Dashboard button: pick a quotation somebody wrote in Word (or PDF) and it is made again in our format for this enquiry. */
export default function WordQuoteButton({ enquiryId, quoteId }: { enquiryId: number; quoteId: number | null }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "done" | "err">("idle");
  const [msg, setMsg] = useState("");
  const [qid, setQid] = useState<number | null>(null);
  const pick = async () => {
    const file = ref.current?.files?.[0]; if (!file) return;
    setState("busy"); setMsg("Reading the file and making it in our format… about a minute");
    const f = new FormData(); f.set("file", file); f.set("enquiryId", String(enquiryId)); if (quoteId) f.set("quoteId", String(quoteId));
    try {
      const r = await fetch("/api/quote-from-file", { method: "POST", body: f }); const j = await r.json();
      if (!r.ok) { setState("err"); setMsg(j.error ?? "That did not work."); }
      else { setState("done"); setQid(j.id); setMsg(`Made ${j.quoteNo}.${j.notes?.length ? " Check: " + j.notes.join(" ") : ""}`); router.refresh(); }
    } catch { setState("err"); setMsg("The connection dropped. Try again."); }
    if (ref.current) ref.current.value = "";
  };
  return (
    <>
      <input ref={ref} type="file" accept=".docx,.pdf" className="hidden" onChange={pick} />
      <button type="button" disabled={state === "busy"} onClick={() => ref.current?.click()} title="A quotation a colleague wrote in Word: upload it and it is made again in our format, with their rollers, rates and number" className={ACT_BTN}>
        {state === "busy" ? "Reading…" : "＋ From Word"}
      </button>
      {msg ? (
        <div role="status" className={`fixed bottom-4 right-4 z-50 max-w-md rounded-lg border-2 bg-white p-3 text-[12px] font-medium leading-snug shadow-xl ${state === "err" ? "border-red-500 text-red-700" : state === "done" ? "border-emerald-600 text-emerald-900" : "border-stone-400 text-stone-800"}`}>
          {msg} {state === "done" && qid ? <><a className="font-bold underline" href={`/quotes/${qid}`}>open it</a> · <a className="font-bold underline" href={`/quotes/${qid}/pdf`} target="_blank">see the PDF</a></> : null}
          {state !== "busy" ? <button type="button" onClick={() => setMsg("")} className="ml-2 font-bold underline">close</button> : null}
        </div>
      ) : null}
    </>
  );
}
