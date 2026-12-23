import Link from "@/components/NoPrefetchLink";
import { PageHead } from "@/components/ui";
import SheetUpload from "@/components/SheetUpload";
import { uploadStatus } from "@/lib/jobworkSheets";

export const dynamic = "force-dynamic";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "never");

export default async function UploadSheets() {
  const st = await uploadStatus();
  return (
    <>
      <PageHead title="Upload the jobwork sheets" sub="The daily Excel sheets of rollers in and rollers out. The Jobwork dashboard is brought in line with them."
        right={<Link href="/jobwork" className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">← Jobwork dashboard</Link>} />
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        {st.map((s) => (
          <div key={s.unit} className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-[13px]">
            <div className="font-bold text-stone-900">{s.unit} sheet</div>
            <div className="text-stone-700">Last loaded: <b>{when(s.at)}</b>{s.name ? <span className="text-stone-500"> · {s.name}</span> : s.at ? <span className="text-stone-500"> · first load, not from this page</span> : null}</div>
          </div>
        ))}
      </div>
      <SheetUpload />
    </>
  );
}
