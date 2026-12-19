export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-1 w-full overflow-hidden rounded-full bg-red-100">
        <div className="h-1 w-1/3 animate-[slide_1s_ease-in-out_infinite] rounded-full bg-red-600" />
      </div>
      <div className="text-sm font-medium text-stone-500">Loading…</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-stone-200 bg-white" />
        ))}
      </div>
    </div>
  );
}
