import { notFound } from "next/navigation";
import { shownNo } from "@/lib/enqno";
import { one, query } from "@/lib/db";
import { actingUser } from "@/lib/session";
import QuoteBuilder, { type StoredLine } from "@/components/QuoteBuilder";
import { PageHead } from "@/components/ui";

export default async function ReviewQuote({ params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  const q = await one<Record<string, string | number | null>>(
    `SELECT q.id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.enquiry_id, q.status, q.attn, q.salutation, q.gst_pct::float8 AS gst_pct,
            q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms, q.unit_id, q.revision_reason, q.approval_note,
            COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, c.name AS client_name, u.name AS manager
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
     LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE q.id=$1`, [id]);
  if (!q) notFound();
  const { me } = await actingUser();
  const [lines, rolls, rates, steel, units, settings] = await Promise.all([
    query<StoredLine>("SELECT description, qty, unit_price::float8 AS unit_price, roll_id, costing FROM quote_lines WHERE quote_id=$1 ORDER BY line_no", [id]),
    query("SELECT id, roll_type, coating, qty, dia, fl, shell_od, shell_thk, bearing_no, bearing_centre FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [q.enquiry_id]),
    query("SELECT id, work_type, section, roll_type, coating, thickness, hardness, min_rate, std_rate, rate_unit, dia_from, dia_to FROM rate_card ORDER BY id"),
    query("SELECT kind, label, rs_per_kg FROM steel_rates ORDER BY kind, rs_per_kg"),
    query("SELECT id, name, address, gst_no FROM units ORDER BY id"),
    query<{ key: string; value: string }>("SELECT key, value FROM settings"),
  ]);
  const st = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  const canReview = me?.role === "admin";

  return (
    <>
      <PageHead
        title={`Review ${q.quote_no}${Number(q.revision) > 0 ? ` (Rev ${q.revision})` : ""}`}
        sub={`${shownNo(q.enquiry_no) ? shownNo(q.enquiry_no) + " · " : ""}${q.client_name} · prepared under ${q.manager ?? "unassigned"} · status: ${String(q.status).replace("_", " ")}`}
      />
      {!canReview && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          You are working as <b>{me?.name}</b>, who is not an approver. Switch to an admin user (sidebar) to approve or edit.
        </div>
      )}
      {q.revision_reason && <div className="mb-4 rounded-lg bg-stone-100 p-3 text-sm"><b>Revision reason:</b> {q.revision_reason}</div>}
      <QuoteBuilder
        mode="review"
        quoteId={id}
        enquiryId={Number(q.enquiry_id)}
        reviseOf={null}
        reviseNo={String(q.quote_no)}
        prefix=""
        nextNumberPreview=""
        rolls={rolls as never}
        rates={rates as never}
        steel={steel as never}
        units={units as never}
        stored={lines}
        note={q.approval_note ? String(q.approval_note) : ""}
        defaults={{
          quote_date: String(q.quote_date),
          extra_terms: q.extra_terms ? String(q.extra_terms) : "",
          validity: String(q.validity ?? ""), delivery: String(q.delivery ?? ""), rate_terms: String(q.rate_terms ?? ""),
          payment_terms: String(q.payment_terms ?? ""), gst: String(q.gst_pct ?? 18), margin: st.margin_pct ?? "40",
          attn: String(q.attn ?? ""), salutation: String(q.salutation ?? "Dear Sir,"), unit_id: q.unit_id ? Number(q.unit_id) : null,
        }}
      />
    </>
  );
}
