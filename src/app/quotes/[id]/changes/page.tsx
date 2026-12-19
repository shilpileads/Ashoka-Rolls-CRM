import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { fmtDate } from "@/components/ui";
import { inrPlain } from "@/lib/costing";

export const dynamic = "force-dynamic";

interface Q {
  id: number; quote_no: string; revision: number; quote_date: string | null; enquiry_id: number; revision_reason: string | null;
  attn: string | null; validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; gst_terms: string | null; extra_terms: string | null;
  gst_pct: number | null; subtotal: number | null;
}
interface L { line_no: number; description: string; qty: number; unit_price: number }
type Kind = "changed" | "added" | "removed" | "same";
interface DR { label: string; before: string | null; after: string | null; kind: Kind }

const FIELDS: [keyof Q, string][] = [["attn", "Kind attn"], ["quote_date", "Date"], ["validity", "Validity"], ["delivery", "Delivery"], ["rate_terms", "Rate"], ["payment_terms", "Payment"], ["gst_terms", "GST"], ["extra_terms", "Extra term"]];
const SEL = `SELECT id, quote_no, revision, quote_date::text, enquiry_id, revision_reason, attn, validity, delivery, rate_terms, payment_terms, gst_terms, extra_terms, gst_pct::float8, subtotal::float8 FROM quotes`;
const firstLine = (d: string) => d.split("\n")[0].trim().toLowerCase().replace(/\s+/g, " ");
const rows = (d: string) => d.split("\n").map((x) => x.trim()).filter(Boolean);
const rs = (n: number) => `₹${inrPlain(n)}`;

// lines are matched by what they say before the colon ("Bearing No", "Shell Thickness"), so a different punctuation or order is not a change; only a different value is
const KEY: Record<string, string> = { bearingcentre: "bearingcentre", bearingcenter: "bearingcentre", pipethickness: "shellthickness", shellthickness: "shellthickness", shelldiaod: "shellod", pipesize: "pipesize" };
const parse = (r: string) => {
  const i = r.indexOf(":");
  const k = (i > 0 ? r.slice(0, i) : r).toLowerCase().replace(/[^a-z0-9]/g, "");
  const v = (i > 0 ? r.slice(i + 1) : "").toLowerCase().replace(/mm|[^a-z0-9]/g, "");
  return { key: KEY[k] ?? k, val: v, label: i > 0 ? r.slice(0, i).trim() : "Roll", shown: i > 0 ? r.slice(i + 1).trim() : r };
};
const diff = (o: string[], n: string[]): DR[] => {
  const os = o.map(parse), used = new Set<number>(), out: DR[] = [], seen = new Set<string>();
  for (const x of n.map(parse)) {
    if (seen.has(x.key + "|" + x.val)) continue; // the same thing written twice (shell thickness and pipe thickness) is one thing
    seen.add(x.key + "|" + x.val);
    const j = os.findIndex((y, i) => !used.has(i) && y.key === x.key);
    if (j < 0) { out.push({ label: x.label, before: null, after: x.shown, kind: "added" }); continue; }
    used.add(j);
    out.push({ label: x.label, before: os[j].shown, after: x.shown, kind: os[j].val === x.val ? "same" : "changed" });
  }
  os.forEach((y, i) => { if (!used.has(i)) out.push({ label: y.label, before: y.shown, after: null, kind: "removed" }); });
  return out;
};

/** What changed between this version of a quotation and the one before it, as a table: only the things that are different, before and after side by side. */
export default async function Changes({ params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  const cur = await one<Q>(`${SEL} WHERE id=$1`, [id]);
  if (!cur) notFound();
  const prev = await one<Q>(`${SEL} WHERE enquiry_id=$1 AND NOT is_test AND quote_no=$2 AND (revision<$3 OR (revision=$3 AND id<$4)) ORDER BY revision DESC, id DESC LIMIT 1`, [cur.enquiry_id, cur.quote_no, cur.revision, cur.id]);
  const lines = (qid: number) => query<L>("SELECT line_no, description, qty::float8 AS qty, unit_price::float8 AS unit_price FROM quote_lines WHERE quote_id=$1 ORDER BY line_no", [qid]);
  const [a, b] = await Promise.all([prev ? lines(prev.id) : Promise.resolve([] as L[]), lines(cur.id)]);

  // pair rolls by their first line (the roll's name and coating); the rest are added / removed
  const used = new Set<number>();
  const pairs = b.map((n) => {
    const j = a.findIndex((o, i) => !used.has(i) && firstLine(o.description) === firstLine(n.description));
    if (j >= 0) used.add(j);
    return { n, o: j >= 0 ? a[j] : null, j };
  });
  const removed = a.filter((_, i) => !used.has(i));
  const client = prev ? (await one<{ name: string }>("SELECT c.name FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [cur.enquiry_id]))?.name ?? "" : "";

  // the two quotations as they read, each line marked against the other side
  type St = "same" | "changed" | "added" | "removed";
  const lineSt = (line: string, other: string[], side: "before" | "after"): St => {
    const x = parse(line), y = other.map(parse).find((z) => z.key === x.key);
    return !y ? (side === "after" ? "added" : "removed") : y.val === x.val ? "same" : "changed";
  };
  interface PL { roll: number; lines: { t: string; s: St }[]; qty: string; price: string; qtyHl: boolean; priceHl: boolean }
  const afterRolls: PL[] = pairs.map(({ n, o }) => {
    const other = o ? rows(o.description) : [];
    return { roll: n.line_no, lines: rows(n.description).map((t) => ({ t, s: o ? lineSt(t, other, "after") : "added" as St })), qty: String(n.qty), price: rs(n.unit_price), qtyHl: !o || o.qty !== n.qty, priceHl: !o || o.unit_price !== n.unit_price };
  });
  const beforeRolls: PL[] = a.map((o, i) => {
    const m = pairs.find((p) => p.j === i);
    const other = m ? rows(m.n.description) : [];
    return { roll: o.line_no, lines: rows(o.description).map((t) => ({ t, s: m ? lineSt(t, other, "before") : "removed" as St })), qty: String(o.qty), price: rs(o.unit_price), qtyHl: !m || m.n.qty !== o.qty, priceHl: !m || m.n.unit_price !== o.unit_price };
  });
  const TERMS: [keyof Q, string][] = [["validity", "Validity"], ["delivery", "Delivery"], ["rate_terms", "Rate"], ["payment_terms", "Payment"], ["gst_terms", "GST"], ["extra_terms", "Extra term"]];
  const termOf = (q: Q | null, k: keyof Q) => (q && q[k] && String(q[k]).trim() ? String(q[k]) : "");

  // every roll becomes a block of rows: price, quantity and each line of its description
  const blocks: { title: string; tag: "NEW ROLL" | "ROLL REMOVED" | "CHANGED" | "SAME"; items: DR[] }[] = [];
  for (const { n, o } of pairs) {
    const title = `Roll ${n.line_no} · ${rows(n.description)[0] ?? ""}`;
    const rest = (d: string) => rows(d).slice(1);
    if (!o) {
      blocks.push({ title, tag: "NEW ROLL", items: [{ label: "Price each", before: null, after: rs(n.unit_price), kind: "added" }, { label: "Quantity", before: null, after: String(n.qty), kind: "added" }, ...diff([], rest(n.description))] });
      continue;
    }
    const items: DR[] = [
      { label: "Price each", before: rs(o.unit_price), after: rs(n.unit_price), kind: o.unit_price !== n.unit_price ? "changed" : "same" },
      { label: "Quantity", before: String(o.qty), after: String(n.qty), kind: o.qty !== n.qty ? "changed" : "same" },
      ...diff(rest(o.description), rest(n.description)),
    ];
    blocks.push({ title, tag: items.some((x) => x.kind !== "same") ? "CHANGED" : "SAME", items });
  }
  for (const o of removed) blocks.push({ title: `Roll ${o.line_no} · ${rows(o.description)[0] ?? ""}`, tag: "ROLL REMOVED", items: [{ label: "Price each", before: rs(o.unit_price), after: null, kind: "removed" }, { label: "Quantity", before: String(o.qty), after: null, kind: "removed" }, ...diff(rows(o.description).slice(1), [])] });
  const show = (k: keyof Q, v: string | null | undefined) => (k === "quote_date" ? (v ? fmtDate(v) : null) : v && String(v).trim() ? String(v) : null);
  const terms: DR[] = prev ? FIELDS.map(([k, label]) => {
    const bf = show(k, prev[k] as string | null), af = show(k, cur[k] as string | null);
    return { label, before: bf, after: af, kind: (bf ?? "") === (af ?? "") ? "same" as Kind : !bf ? "added" as Kind : !af ? "removed" as Kind : "changed" as Kind };
  }).filter((x) => x.before !== null || x.after !== null) : [];

  const changedBlocks = blocks.filter((x) => x.tag !== "SAME").map((x) => ({ ...x, items: x.items.filter((i) => i.kind !== "same") }));
  const sameItems = blocks.map((x) => ({ title: x.title, items: x.items.filter((i) => i.kind === "same") })).filter((x) => x.items.length && blocks.find((y) => y.title === x.title)?.tag !== "ROLL REMOVED");
  const changedTerms = terms.filter((x) => x.kind !== "same"), sameTerms = terms.filter((x) => x.kind === "same");
  const count = changedBlocks.reduce((s, x) => s + x.items.length, 0) + changedTerms.length;
  const label = (v: Q) => (v.revision === 0 ? "Original" : `Revision ${v.revision}`);

  const TagChip = ({ t }: { t: string }) => <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-bold ${t === "NEW ROLL" ? "bg-emerald-100 text-emerald-900" : t === "ROLL REMOVED" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>{t}</span>;
  const Items = ({ items }: { items: DR[] }) => (
    <>{items.map((x, i) => (
      <tr key={i} className="border-t border-stone-200 align-top">
        <td className="w-[24%] px-3 py-2 font-semibold text-stone-800">{x.label}</td>
        <td className={`px-3 py-2 ${x.before === null ? "text-stone-400" : x.kind === "same" ? "text-stone-700" : "bg-red-50 text-red-900"}`}>{x.before ?? "not there"}</td>
        <td className={`px-3 py-2 ${x.after === null ? "text-stone-400" : x.kind === "same" ? "text-stone-700" : "bg-emerald-50 font-bold text-emerald-900"}`}>{x.after ?? "removed"}</td>
      </tr>
    ))}</>
  );

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-2 text-[12px]"><Link href={`/quotes/${id}`} className="text-stone-600 hover:text-red-700">← {cur.quote_no} {cur.revision > 0 ? `· Revision ${cur.revision}` : ""}</Link></div>
      <h1 className="text-xl font-bold text-stone-900">What changed</h1>
      {!prev ? (
        <p className="mt-2 rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-700">This is the first version of {cur.quote_no}, so there is nothing before it to compare with.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-stone-700">
            <b>{label(cur)}</b> compared with <b>{label(prev)}</b> · {count ? <b>{count} thing{count === 1 ? "" : "s"} changed</b> : "nothing different in the lines or terms"}
            {cur.revision_reason ? <> · reason noted: <i>{cur.revision_reason}</i></> : null}
          </p>

          <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold"><span className="rounded bg-red-100 px-1.5 py-0.5 text-red-900">red = what it said before / what was taken out</span><span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900">green = what it says now / what was added</span></div>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <Paper side="before" title={label(prev)} q={prev} other={cur} client={client} rolls={beforeRolls} terms={TERMS} termOf={termOf} />
            <Paper side="after" title={label(cur)} q={cur} other={prev} client={client} rolls={afterRolls} terms={TERMS} termOf={termOf} />
          </div>
          {count > 0 && <h2 className="mt-5 text-[15px] font-bold text-stone-900">The changes, as a list</h2>}
          {count > 0 && (
            <div className="mt-2 overflow-hidden rounded-xl border border-stone-300 bg-white shadow-sm">
              <table className="w-full text-left text-[13.5px]">
                <thead className="bg-stone-100 text-[11px] uppercase tracking-wide text-stone-600">
                  <tr><th className="px-3 py-2">What</th><th className="px-3 py-2">Before · {label(prev)} · {fmtDate(prev.quote_date)}</th><th className="px-3 py-2">Now · {label(cur)} · {fmtDate(cur.quote_date)}</th></tr>
                </thead>
                <tbody>
                  {changedBlocks.map((bl, n) => (
                    <FragmentRows key={n} head={<><b>{bl.title}</b> <TagChip t={bl.tag} /></>}><Items items={bl.items} /></FragmentRows>
                  ))}
                  {changedTerms.length > 0 && <FragmentRows head={<b>Terms and details</b>}><Items items={changedTerms} /></FragmentRows>}
                </tbody>
              </table>
            </div>
          )}

          {(sameItems.length > 0 || sameTerms.length > 0) && (
            <details className="mt-3 rounded-xl border border-stone-300 bg-white text-[13px] shadow-sm">
              <summary className="cursor-pointer px-3 py-2 font-semibold text-stone-700">Stayed the same ({sameItems.reduce((s, x) => s + x.items.length, 0) + sameTerms.length} items)</summary>
              <table className="w-full text-left"><tbody>
                {sameItems.map((bl, n) => (<FragmentRows key={n} head={<b className="text-stone-700">{bl.title}</b>}>{bl.items.map((x, i) => (<tr key={i} className="border-t border-stone-200"><td className="w-[24%] px-3 py-1.5 text-stone-600">{x.label}</td><td className="px-3 py-1.5 text-stone-800" colSpan={2}>{x.after}</td></tr>))}</FragmentRows>))}
                {sameTerms.length > 0 && <FragmentRows head={<b className="text-stone-700">Terms and details</b>}>{sameTerms.map((x, i) => (<tr key={i} className="border-t border-stone-200"><td className="w-[24%] px-3 py-1.5 text-stone-600">{x.label}</td><td className="px-3 py-1.5 text-stone-800" colSpan={2}>{x.after}</td></tr>))}</FragmentRows>}
              </tbody></table>
            </details>
          )}
          <p className="mt-3 text-[11px] text-stone-500">Compared from the lines and terms saved in the app. For a quotation made outside the app, the PDF itself is the final word: <a className="text-red-700 hover:underline" href={`/quotes/${prev.id}/pdf`} target="_blank">before</a> · <a className="text-red-700 hover:underline" href={`/quotes/${cur.id}/pdf`} target="_blank">after</a>.</p>
        </>
      )}
    </div>
  );
}

/** A heading row spanning the table, then the rows under it. */
function FragmentRows({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-t border-stone-300 bg-stone-50"><td colSpan={3} className="px-3 py-1.5 text-[13px]">{head}</td></tr>
      {children}
    </>
  );
}

const hlCls = (side: "before" | "after", on: boolean) => (!on ? "" : side === "before" ? "rounded bg-red-100 px-1 text-red-900" : "rounded bg-emerald-100 px-1 font-semibold text-emerald-900");

/** One version of the quotation laid out like the quotation itself; whatever differs from the other version is coloured. */
function Paper({ side, title, q, other, client, rolls, terms, termOf }: {
  side: "before" | "after"; title: string; q: Q; other: Q; client: string;
  rolls: { roll: number; lines: { t: string; s: "same" | "changed" | "added" | "removed" }[]; qty: string; price: string; qtyHl: boolean; priceHl: boolean }[];
  terms: [keyof Q, string][]; termOf: (q: Q | null, k: keyof Q) => string;
}) {
  const diffAttn = (q.attn ?? "") !== (other.attn ?? ""), diffDate = (q.quote_date ?? "") !== (other.quote_date ?? "");
  return (
    <div className={`overflow-hidden rounded-xl border-2 bg-white shadow-sm ${side === "before" ? "border-red-200" : "border-emerald-300"}`}>
      <div className={`flex items-center justify-between px-3 py-1.5 text-[12px] font-bold uppercase tracking-wide ${side === "before" ? "bg-red-50 text-red-900" : "bg-emerald-50 text-emerald-900"}`}>
        <span>{side === "before" ? "Before" : "Now"} · {title}</span><span>{fmtDate(q.quote_date)}</span>
      </div>
      <div className="space-y-2 px-4 py-3 text-[13px] text-stone-900">
        <div className="flex flex-wrap justify-between gap-2 border-b border-stone-200 pb-2">
          <div><b className="text-[14px]">M/s. {client}</b><div className="mt-0.5 text-stone-600">Kind attn.: <span className={hlCls(side, diffAttn)}>{q.attn || "—"}</span></div></div>
          <div className="text-right"><div className="text-stone-600">Quotation No.</div><div className="font-semibold">{q.quote_no}</div><div className="text-stone-600">Dated <span className={hlCls(side, diffDate)}>{fmtDate(q.quote_date)}</span></div></div>
        </div>
        <table className="w-full text-left">
          <thead><tr className="text-[10.5px] uppercase tracking-wide text-stone-500"><th className="w-8 py-1">S.No.</th><th className="py-1">Particulars</th><th className="w-12 py-1 text-right">Qty</th><th className="w-28 py-1 text-right">Price in Rs.</th></tr></thead>
          <tbody>{rolls.map((r) => (
            <tr key={r.roll} className="border-t border-stone-200 align-top">
              <td className="py-1.5">{r.roll}.</td>
              <td className="py-1.5">{r.lines.map((l, i) => (<div key={i} className={`my-0.5 ${i === 0 ? "font-semibold" : ""} ${l.s === "same" ? "" : hlCls(side, true)}`}>{l.t}</div>))}</td>
              <td className="py-1.5 text-right"><span className={hlCls(side, r.qtyHl)}>{r.qty}</span></td>
              <td className="py-1.5 text-right tabular-nums"><span className={hlCls(side, r.priceHl)}>{r.price}</span> each</td>
            </tr>))}</tbody>
        </table>
        <div className="border-t border-stone-200 pt-2">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-500">Terms &amp; conditions</div>
          {terms.map(([k, lab]) => {
            const mine = termOf(q, k), theirs = termOf(other, k);
            if (!mine && !theirs) return null;
            return (<div key={String(k)} className="flex gap-2 py-0.5"><span className="w-20 shrink-0 text-stone-600">{lab}</span><span className={hlCls(side, mine !== theirs)}>{mine || "—"}</span></div>);
          })}
        </div>
      </div>
    </div>
  );
}
