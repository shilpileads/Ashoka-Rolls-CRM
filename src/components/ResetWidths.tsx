"use client";

/** Puts every tracker column back to its normal width (the widths you dragged are remembered in this browser, and a narrow one can make text spill over its neighbour). */
export default function ResetWidths() {
  return (
    <button type="button" className="ml-2 rounded-full border border-stone-400 px-2 py-0.5 text-[11px] font-semibold text-black hover:bg-stone-100"
      title="Put all columns back to their normal width"
      onClick={() => { try { localStorage.removeItem("col-widths"); } catch { /* private window */ } window.location.reload(); }}>
      Reset column widths
    </button>
  );
}
