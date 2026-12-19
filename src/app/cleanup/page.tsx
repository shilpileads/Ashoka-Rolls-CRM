import { listJunk } from "@/lib/cleanup";
import { removeTicked } from "./actions";

export const dynamic = "force-dynamic";

export default async function CleanupPage({ searchParams }: { searchParams: Promise<{ done?: string; skipped?: string }> }) {
  const sp = await searchParams;
  const rows = await listJunk();
  return (
    <div className="mx-auto max-w-5xl text-black">
      <h1 className="text-xl font-bold">Clean-up: enquiries the app made by mistake</h1>
      <p className="mb-2 text-sm">The app made these itself from promotions, alerts and offers (no quotation, no PO, no rollers). Every line starts <b>ticked = will be removed</b>. <b>Untick any that is a real enquiry</b>, then press the button at the bottom. A backup and an undo file are saved first. The mails stay in Gmail and in the app; only these records go.</p>
      {sp.done !== undefined && <p className="mb-2 rounded-lg border-2 border-black bg-amber-100 px-3 py-2 text-sm font-semibold">Removed {sp.done} enquiries{sp.skipped && sp.skipped !== "0" ? ` (${sp.skipped} were skipped because they no longer match)` : ""}. An undo file was saved in the data folder.</p>}
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <input id="flt" placeholder="Type to filter the list…" className="w-72 rounded-lg border border-stone-400 bg-white px-3 py-1.5 placeholder:text-stone-600" />
        <button type="button" id="all" className="rounded-lg border border-black px-3 py-1.5 font-semibold">Tick all shown</button>
        <button type="button" id="none" className="rounded-lg border border-black px-3 py-1.5 font-semibold">Untick all shown</button>
        <span id="cnt" className="font-semibold" />
      </div>
      <form action={removeTicked}>
        <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-300 bg-stone-100 text-left text-xs font-bold uppercase tracking-wide"><tr><th className="px-3 py-2">Remove</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Company / sender</th><th className="px-3 py-2">Mail subject</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="row border-t border-stone-200">
                  <td className="px-3 py-1.5"><input type="checkbox" name="id" value={r.id} defaultChecked className="h-4 w-4" /></td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{r.enquiry_date?.slice(0, 10)}</td>
                  <td className="px-3 py-1.5 font-semibold">{r.company ?? "—"}</td>
                  <td className="px-3 py-1.5">{r.subject ?? "—"}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={4} className="px-3 py-4 text-center">Nothing to clean up.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="sticky bottom-0 mt-3 flex items-center gap-3 border-t border-stone-300 bg-white py-3">
          <button type="submit" className="rounded-lg bg-black px-4 py-2 text-sm font-bold text-white">Remove the ticked ones</button>
          <span className="text-sm">{rows.length} suspected in total.</span>
        </div>
      </form>
      <script dangerouslySetInnerHTML={{ __html: "(function(){var f=document.getElementById('flt'),rs=[].slice.call(document.querySelectorAll('tr.row')),c=document.getElementById('cnt');function shown(){return rs.filter(function(r){return r.style.display!=='none'})}function upd(){var t=rs.filter(function(r){return r.querySelector('input').checked}).length;c.textContent=t+' ticked to remove'}f.addEventListener('input',function(){var v=f.value.toLowerCase();rs.forEach(function(r){r.style.display=r.textContent.toLowerCase().indexOf(v)<0?'none':''})});document.getElementById('all').onclick=function(){shown().forEach(function(r){r.querySelector('input').checked=true});upd()};document.getElementById('none').onclick=function(){shown().forEach(function(r){r.querySelector('input').checked=false});upd()};rs.forEach(function(r){r.querySelector('input').addEventListener('change',upd)});upd()})();" }} />
    </div>
  );
}
