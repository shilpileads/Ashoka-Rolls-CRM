import type { JStep } from "@/lib/journey2";

const short = (d: string | null) => (d ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "");

/**
 * The whole journey of one enquiry on one line. Green = in the app's records, blue = only seen in the mails, grey = nothing yet.
 * A step that is missing while a later one is done (an invoice with no quotation) is shown in amber as "not in the app", so it is never mistaken for "never happened".
 */
export default function JourneyStrip({ steps, adding }: { steps: JStep[]; adding?: Record<string, string> }) {
  const lastDone = steps.reduce((a, s, i) => (s.state !== "none" ? i : a), 0);
  return (
    <ol className="flex flex-wrap items-stretch gap-1 text-[11px]">
      {steps.map((s, i) => {
        const gap = s.state === "none" && i < lastDone && s.key !== "rev" && s.key !== "adv" && s.key !== "pisent";
        const tone = s.state === "app" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : s.state === "mail" ? "border-sky-300 bg-sky-50 text-sky-900" : gap ? "border-amber-300 bg-amber-50 text-amber-900" : "border-stone-200 bg-white text-stone-400";
        return (
          <li key={s.key} className={`flex items-center gap-1 rounded-md border px-2 py-0.5 ${tone}`} title={s.note ?? ""}>
            <span className="font-bold">{s.state === "none" ? (gap ? "?" : "○") : "✓"}</span>
            <span className="font-semibold">{s.label}</span>
            {s.date && <span className="tabular-nums">{short(s.date)}</span>}
            {s.state === "mail" && <span className="rounded bg-white/70 px-1 text-[9.5px] font-semibold uppercase">by mail</span>}
            {adding?.[s.key] && <span className="rounded bg-red-600 px-1 text-[9.5px] font-bold uppercase text-white">{adding[s.key]}</span>}
            {gap && <span className="text-[9.5px] font-semibold uppercase">not in app</span>}
            {s.state === "app" && s.note && s.key === "quote" && <span className="text-[10px] opacity-80">{s.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}
