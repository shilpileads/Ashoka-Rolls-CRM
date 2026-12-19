import Link from "@/components/NoPrefetchLink";
import { docHref } from "@/lib/files";

/** A done step that is not on record in the app: shown in red so the gap is obvious. */
export function Miss({ what = "not recorded" }: { what?: string }) {
  return <span title="This step happened (a later step exists) but nothing is recorded for it in the app" className="rounded bg-red-100 px-1 font-semibold text-red-700">{what}</span>;
}

/** "+N" that opens a small panel with everything behind it. No script: a native details element. */
export function More({ n, title, children, wide = false }: { n: number; title: string; children: React.ReactNode; wide?: boolean }) {
  if (n <= 0) return null;
  return (
    <details className="relative ml-1 inline-block align-middle">
      <summary className="cursor-pointer list-none rounded bg-stone-100 px-1 text-[10px] font-semibold text-stone-700 hover:bg-stone-200 [&::-webkit-details-marker]:hidden" title={title}>+{n}</summary>
      <div className={`absolute left-0 top-5 z-30 max-h-80 overflow-auto rounded-lg border border-stone-300 bg-white p-2 text-[11px] shadow-xl ${wide ? "w-[34rem]" : "w-72"}`}>
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-stone-500">{title}</div>
        {children}
      </div>
    </details>
  );
}

export function FileLink({ url, href, label = "open" }: { url?: string | null; href?: string | null; label?: string }) {
  const h = href ?? docHref(url ?? null);
  return h ? <a href={h} target="_blank" className="text-red-700 hover:underline">{label}</a> : <span className="text-stone-400">—</span>;
}

export function MailLink({ mid, label = "mail" }: { mid: string | null | undefined; label?: string }) {
  return mid ? <a href={`/mail/open?m=${encodeURIComponent(mid)}`} target="_blank" rel="noreferrer" className="text-red-700 hover:underline">{label}</a> : <span className="text-stone-400">—</span>;
}

/** Small link under a date: a document or a mail, shown only when it exists. */
export function Doc({ url, href, label }: { url?: string | null; href?: string | null; label: string }) {
  const h = href ?? docHref(url ?? null);
  return h ? <a href={h} target="_blank" className={OPEN_BTN}>Open {label}</a> : null;
}
/** The one look for "open this document" everywhere in the tracker. */
export const OPEN_BTN = "rounded border border-stone-400 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-900 hover:border-red-500 hover:text-red-700";
/** Things you DO (add, revise, delete) look like this; things you only SEE are plain text and links. */
export const ACT_BTN = "inline-flex items-center gap-0.5 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:border-red-500 hover:bg-red-100";
export const SEE_LINK = "text-stone-950 underline decoration-stone-400 underline-offset-2 hover:text-red-700";
export function Mail({ mid, label = "mail", btn = false }: { mid: string | null | undefined; label?: string; btn?: boolean }) {
  return mid ? <a href={`/mail/open?m=${encodeURIComponent(mid)}`} target="_blank" rel="noreferrer" title="Opens the mail in Gmail (marketing@) when it is there, else the app's copy" className={btn ? OPEN_BTN : "text-red-700 hover:underline"}>{label}</a> : null;
}
/** One step of the journey: the date, and under it the file and the mail. */
export function Stamp({ date, note, children, stack = false }: { date: string | null | undefined; note?: React.ReactNode; children?: React.ReactNode; stack?: boolean }) {
  return (
    <div className="leading-tight">
      <div className="flex min-h-[22px] items-center">{date ?? <span className="text-stone-400">—</span>}{note}</div>
      {children ? <div className={stack ? "mt-1.5 flex flex-col items-start gap-1 text-[10px]" : "mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]"}>{children}</div> : null}
    </div>
  );
}

export type DotState = "done" | "mid" | "gap" | "todo" | "skip";
const DOT_TXT: Record<DotState, string> = { done: "Done", mid: "Started, not finished", gap: "Happened, but nothing is recorded in the app", todo: "Not yet", skip: "Not needed (yet)" };
/** One point on the row's timeline: a line across the cell with a dot on it. Green once done; the line is green up to the last finished step. */
export function Dot({ s, left, right, label }: { s: DotState; left: boolean; right: boolean; label?: string }) {
  const g = "bg-emerald-500", n = "bg-stone-300";
  const dot = s === "done" ? "bg-emerald-500 border-emerald-600 text-white" : s === "mid" ? "bg-amber-400 border-amber-500 text-white" : s === "gap" ? "bg-red-100 border-red-400 text-red-700" : s === "skip" ? "bg-white border-stone-300 text-transparent" : "bg-white border-stone-300 text-stone-300";
  return (
    <div className="relative flex h-5 items-center" title={`${label ?? ""} ${DOT_TXT[s]}`.trim()}>
      <span className={`absolute left-0 top-1/2 h-[3px] w-1/2 -translate-y-1/2 ${left ? g : n}`} />
      <span className={`absolute right-0 top-1/2 h-[3px] w-1/2 -translate-y-1/2 ${right ? g : n}`} />
      <span className={`relative z-[1] ml-1.5 flex h-4 w-4 items-center justify-center rounded-full border-2 text-[9px] font-bold leading-none ${dot}`}>{s === "done" ? "✓" : s === "gap" ? "?" : s === "mid" ? "…" : ""}</span>
    </div>
  );
}
