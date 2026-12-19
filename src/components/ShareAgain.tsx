"use client";
import { useState } from "react";
import { sendQuote } from "@/lib/actions";
import type { BarData } from "@/lib/quoteBar";

const hot = "rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40";

/** A quotation that has already gone: mail the same PDF again, to more people or to the same people, without making a revision. */
export default function ShareAgain({ d }: { d: BarData }) {
  const [open, setOpen] = useState(false);
  const [inTrail, setInTrail] = useState(true);
  const first = (d.body.split("\n").find((l) => l.trim()) ?? "Dear Sir,").trim();
  const body = `${first}\n\nRe-sharing our quotation ${d.quoteNo} for your reference. Please find it attached.\n\nPlease let us know if you need any clarification. We look forward to your valuable order.`;
  return (
    <div className="rounded-xl border border-stone-300 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen(!open)} className="rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-900 hover:border-stone-500">{open ? "Close" : "Email this quotation again / add people"}</button>
        <span className="text-[12px] text-stone-500">Same PDF, no new revision. New addresses are saved as contacts of the company.</span>
      </div>
      {open && (
        <form action={sendQuote} className="mt-3 space-y-2">
          <input type="hidden" name="id" value={d.quoteId} /><input type="hidden" name="back" value={`/quotes/${d.quoteId}`} /><input type="hidden" name="resend" value="1" />
          {!d.gmailOk && <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">Gmail is not connected yet, so the mail cannot go from here.</div>}
          <div className="rounded-lg border border-stone-200">
            {d.people.map((p) => (
              <div key={p.id} className="flex items-center gap-3 border-t border-stone-100 px-3 py-1.5 text-[13px] first:border-0">
                <select name={`r_${p.id}`} defaultValue="" className="rounded-md border border-stone-300 bg-white px-1.5 py-0.5 text-xs"><option value="">—</option><option value="to">To</option><option value="cc">Cc</option></select>
                <span className="font-medium">{p.name ?? p.email}</span>{p.designation && <span className="text-xs text-stone-600">{p.designation}</span>}
                <span className="ml-auto text-xs text-stone-600">{p.email}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <input name="to" placeholder="Another To address (new ones are saved as contacts)" className="rounded border border-stone-300 px-2 py-1.5 text-sm" />
            <input name="cc" placeholder="Another Cc address" className="rounded border border-stone-300 px-2 py-1.5 text-sm" />
          </div>
          {d.trail && (
            <label className="flex items-center gap-2 rounded-md bg-sky-50 px-3 py-1.5 text-[13px] text-sky-900">
              <input type="checkbox" name="trail" value="1" checked={inTrail} onChange={(e) => setInTrail(e.target.checked)} />
              <span>{d.trail.kind === "client" ? "Reply on the client's own mail (you can still change To and Cc)" : "Reply on the same mail trail as the quotation already sent"}</span>
            </label>
          )}
          <input name="subject" key={inTrail ? "t" : "n"} defaultValue={d.trail && inTrail ? d.trail.subject : d.subject} className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm" />
          <textarea name="body" rows={6} defaultValue={body} className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm" />
          <button disabled={!d.gmailOk} className={hot}>Send email</button>
        </form>
      )}
    </div>
  );
}
