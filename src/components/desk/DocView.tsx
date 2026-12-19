"use client";
/** One paper that can be opened on the same screen, so nothing typed or uploaded is lost. `type` says how to show it. */
export interface Doc { label: string; href: string; type: "pdf" | "image" | "link" }

export function DocView({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  return (
    <div className="rounded-xl border-2 border-stone-800 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-300 px-3 py-2 text-[13px]">
        <b className="text-stone-900">{doc.label}</b>
        <span className="flex gap-4">
          <a href={doc.href} target="_blank" className="font-semibold text-red-700 underline">Open in a new tab</a>
          <button type="button" onClick={onClose} className="font-semibold text-stone-700 underline">Close</button>
        </span>
      </div>
      {doc.type === "image"
        // eslint-disable-next-line @next/next/no-img-element
        ? <div className="max-h-[75vh] overflow-auto p-2"><img src={doc.href} alt={doc.label} className="max-w-full" /></div>
        : <iframe src={doc.href} title={doc.label} className="h-[75vh] w-full" />}
    </div>
  );
}

export const docButton = (on: boolean) => `rounded-md border px-3 py-1.5 text-[12.5px] font-semibold ${on ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white text-red-700 hover:border-red-400"}`;
