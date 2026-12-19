import Link from "@/components/NoPrefetchLink";
import { moneyDash } from "@/lib/money";
import { inrShort } from "@/lib/estimate";
import { fmtDate } from "@/components/ui";

const Tile = ({ label, value, sub, tone = "text-stone-950", src }: { label: string; value: string; sub?: React.ReactNode; tone?: string; src: "Tally" | "App" }) => (
  <div className="rounded-xl border border-stone-300 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-bold uppercase tracking-wide text-stone-700">{label}</span>
      <span className={`rounded px-1.5 text-[9.5px] font-bold ${src === "Tally" ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{src}</span>
    </div>
    <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
    {sub && <div className="mt-0.5 text-[11.5px] text-stone-700">{sub}</div>}
  </div>
);

/** The money picture for the MD: what Tally says has happened, and the few things only the app knows. */
export default async function MoneyDash() {
  const m = await moneyDash();
  const o = m.outstanding;
  const worst = Math.max(1, ...o.ageing.map((a) => a.v));
  const late = o.ageing.slice(1).reduce((t, a) => t + a.v, 0);
  const d = (s: string | null) => (s ? fmtDate(s) : "no data");
  return (
    <section className="mt-6">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[13px] font-bold uppercase tracking-wider text-stone-700">Money</h2>
        <span className="text-[12px] text-stone-600">Tally as of {d(m.asOf.bills)} (open bills) · latest Tally invoice {d(m.asOf.invoices)} · latest Tally receipt {d(m.asOf.receipts)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile src="Tally" label="Invoiced" value={inrShort(m.invoiced.month.v)} sub={<>{m.monthLabel} · {m.invoiced.month.n} invoices<br />{m.fyLabel}: <b>{inrShort(m.invoiced.fy.v)}</b> · {m.invoiced.fy.n}</>} />
        <Tile src="Tally" label="Collected" value={inrShort(m.collected.month.v)} sub={<>{m.monthLabel} · {m.collected.month.n} receipts<br />{m.fyLabel}: <b>{inrShort(m.collected.fy.v)}</b> · {m.collected.fy.n}</>} tone="text-emerald-700" />
        <Tile src="Tally" label="Outstanding" value={inrShort(o.total)} sub={<>{o.bills} open bills · <b className="text-red-700">{inrShort(late)}</b> past due<br />{o.byUnit.map((u) => `${u.unit.replace(" (old company)", " old")} ${inrShort(u.v)}`).join(" · ")}</>} tone="text-red-700" />
        <Tile src="App" label="Order book" value={inrShort(m.orderBook.v)} sub={<>{m.orderBook.n} POs of the last 6 months, not invoiced yet<br />Last 30 days: {m.po30.n} POs {inrShort(m.po30.v)} · quoted {m.quoted30.n} for {inrShort(m.quoted30.v)}</>} />
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-5">
        <div className="rounded-xl border border-stone-300 bg-white p-3 lg:col-span-2">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-700">Who owes us, by how late</div>
          {o.ageing.map((a) => (
            <div key={a.l} className="mb-1.5 text-[12px]">
              <div className="flex justify-between"><span>{a.l}</span><span className="tabular-nums"><b>{inrShort(a.v)}</b> <span className="text-stone-500">· {a.n}</span></span></div>
              <div className="h-1.5 rounded bg-stone-100"><div className={`h-1.5 rounded ${a.l === "Not due yet" ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: `${Math.max(2, (a.v / worst) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-stone-300 bg-white p-3 lg:col-span-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-700">Biggest outstanding</div>
          <table className="w-full text-[12px]">
            <tbody>
              {m.debtors.map((x) => (
                <tr key={x.key} className="border-t border-stone-100 first:border-0">
                  <td className="py-1 pr-2">{x.client_id ? <Link href={`/?period=all&tally=all&m=all&client=${x.client_id}`} className="font-medium hover:text-red-700">{x.name}</Link> : <span title="not matched to a company in the app">{x.name}</span>}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-stone-600">{x.bills} bill{x.bills === 1 ? "" : "s"}</td>
                  <td className={`py-1 pr-2 text-right tabular-nums ${x.days > 90 ? "font-semibold text-red-700" : "text-stone-600"}`}>{x.days > 0 ? `${x.days} days late` : "not due"}</td>
                  <td className="py-1 text-right font-semibold tabular-nums">{inrShort(x.v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-[12.5px] text-stone-800">
        <b>Advances against proformas (not in Tally):</b>{" "}
        {m.advances.n > 0 ? <>{inrShort(m.advances.v)} across {m.advances.n} orders, not yet invoiced.</> : <>none recorded yet.</>}{" "}
        <span className="text-stone-600">{m.advances.pisWith} of {m.advances.pis} proformas have an advance on record, so this number is a floor until advances are entered or read from the payment mails.</span>
      </div>
      <p className="mt-1 text-[11px] text-stone-500">Invoice and receipt values are as Tally holds them (invoice totals include GST). Order book and quotation values are before GST.</p>
    </section>
  );
}
