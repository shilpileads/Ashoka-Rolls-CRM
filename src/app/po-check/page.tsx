import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { docHref } from "@/lib/files";
import { candidatesFor, getSaved, loadOurs } from "@/lib/poCheck";
import { PoCheckPanel } from "@/components/PoCheckPanel";

export const dynamic = "force-dynamic";

/** The client's PO (or POs, when one order was split) and whatever it is checked against, open side by side, with what differs listed below. */
export default async function PoCheckPage({ searchParams }: { searchParams: Promise<{ po?: string; against?: string }> }) {
  const sp = await searchParams;
  const ids = [...new Set((sp.po ?? "").split(",").map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n)))].sort((a, b) => a - b).slice(0, 6);
  const pos = ids.length ? await query<{ id: number; enquiry_id: number; po_no: string | null; pdf_url: string | null; company: string }>(
    "SELECT p.id, p.enquiry_id, p.po_no, p.pdf_url, c.name AS company FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id WHERE p.id = ANY($1::int[]) ORDER BY p.id", [ids]) : [];
  if (!pos.length) return <p className="text-sm text-black">That PO is not in the app. <Link href="/" className="underline">Back to the tracker</Link></p>;
  const first = pos[0];
  const cands = await candidatesFor(first.enquiry_id);
  const against = /^(pi|quote)-\d+$/.test(sp.against ?? "") ? sp.against! : cands[0]?.key;
  const ours = against ? await loadOurs(against) : null;
  const poIds = pos.map((p) => p.id);
  const saved = against ? await getSaved(poIds, against) : null;
  const hrefs = pos.map((p) => docHref(p.pdf_url));
  const many = pos.length > 1;
  const sameEnquiry = await query<{ id: number; po_no: string | null }>("SELECT id, po_no FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id", [first.enquiry_id]);
  return (
    <div className="space-y-4 text-black">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <Link href="/" className="underline">Back to the tracker</Link>
        <Link href={`/enquiries/${first.enquiry_id}`} className="underline">Open the enquiry</Link>
      </div>
      <div>
        <div className="text-[12px] font-bold uppercase tracking-wider text-red-700">Check PO{many ? "s" : ""}</div>
        <h1 className="text-[24px] font-semibold">{first.company} · {many ? `${pos.length} POs: ${pos.map((p) => p.po_no ?? "").join(" + ")}` : `PO ${first.po_no ?? ""}`}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]"><span className="font-semibold">Checking against</span>
          {cands.map((c) => <Link key={c.key} href={`/po-check?po=${poIds.join(",")}&against=${c.key}`} className={`rounded-full border px-2.5 py-0.5 font-semibold ${c.key === against ? "border-black bg-black text-white" : "border-stone-400 hover:bg-stone-100"}`}>{c.label}{c.suggested ? " · suggested" : ""}</Link>)}
          {cands.length === 0 ? <span>nothing yet: make a PI or quotation first</span> : null}
        </div>
        {sameEnquiry.length > 1 ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]"><span className="font-semibold">POs</span>
            <Link href={`/po-check?po=${sameEnquiry.map((p) => p.id).join(",")}&against=${against ?? ""}`} className={`rounded-full border px-2.5 py-0.5 font-semibold ${poIds.length === sameEnquiry.length ? "border-black bg-black text-white" : "border-stone-400 hover:bg-stone-100"}`}>All {sameEnquiry.length} added together</Link>
            {sameEnquiry.map((p) => <Link key={p.id} href={`/po-check?po=${p.id}&against=${against ?? ""}`} className={`rounded-full border px-2.5 py-0.5 font-semibold ${poIds.length === 1 && poIds[0] === p.id ? "border-black bg-black text-white" : "border-stone-400 hover:bg-stone-100"}`}>{p.po_no ?? "PO"} alone</Link>)}
          </div>
        ) : null}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-3">
          {pos.map((p, i) => (
            <section key={p.id} className="rounded-xl border border-stone-300 bg-white p-2">
              <div className="mb-1 flex items-center justify-between px-2 text-[12px] font-bold uppercase tracking-wider"><span>Client's PO {p.po_no ?? ""}</span>{hrefs[i] ? <a href={hrefs[i]!} target="_blank" rel="noreferrer" className="font-semibold normal-case text-red-700 hover:underline">open in a tab ↗</a> : null}</div>
              {hrefs[i] ? <iframe title={`PO ${p.po_no ?? ""}`} src={hrefs[i]!} className={`${many ? "h-[46vh]" : "h-[70vh]"} w-full rounded-lg border border-stone-200`} /> : <div className="p-6 text-[13px]">This PO's document is not saved, so it cannot be shown or checked.</div>}
            </section>
          ))}
        </div>
        <section className="h-fit rounded-xl border border-stone-300 bg-white p-2">
          <div className="mb-1 flex items-center justify-between px-2 text-[12px] font-bold uppercase tracking-wider"><span>{ours?.label ?? "Our document"}</span>{ours?.href ? <a href={ours.href} target="_blank" rel="noreferrer" className="font-semibold normal-case text-red-700 hover:underline">open in a tab ↗</a> : null}</div>
          {ours?.href ? <iframe title="Ours" src={ours.href} className={`${many ? "h-[94vh]" : "h-[70vh]"} w-full rounded-lg border border-stone-200`} /> : <div className="p-6 text-[13px]">Choose a PI or quotation above.</div>}
        </section>
      </div>

      {against && hrefs.every(Boolean) ? <PoCheckPanel key={`${against}@${poIds.join(",")}`} pos={poIds} against={against} initial={saved?.result ?? null} status0={saved?.status ?? null} note0={saved?.note ?? null} /> : null}
    </div>
  );
}
