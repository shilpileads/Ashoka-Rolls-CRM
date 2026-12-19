/** The top of the dashboard: title and actions, then the two views and (for Enquiries) every filter, together in one bar. */
export default function ViewTabs({ v, mid, right, title, sub, actions }: { v: "enq" | "cli"; mid?: React.ReactNode; right?: React.ReactNode; title?: string; sub?: string; actions?: React.ReactNode }) {
  const bar = (
    <div className="flex flex-wrap items-center gap-2">
      {mid}
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
  if (!title) return <div className="mb-4">{bar}</div>;
  return (
    <div className="mb-3">
      <h1 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h1>
      {sub && <p className="text-[12.5px] text-stone-500">{sub}</p>}
      {(mid || right) ? <div className="mt-2">{bar}</div> : null}
    </div>
  );
}
