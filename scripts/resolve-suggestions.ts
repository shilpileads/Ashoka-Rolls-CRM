// Settles every "to confirm" item the way a person would: the enquiry whose quoted amount matches the invoice / PO amount wins; if none matches, the record stays where it is. App STOPPED.
import { query, run } from "../src/lib/db";
(async () => {
  const subs = await query<{ kind: string; subject_id: number }>("SELECT DISTINCT kind, subject_id FROM match_suggestions WHERE status='pending'");
  let moved = 0, kept = 0;
  for (const s of subs) {
    const amt = s.kind === "invoice"
      ? (await query<{ a: number | null }>("SELECT amount::float8 a FROM invoices WHERE id=$1", [s.subject_id]))[0]?.a
      : (await query<{ a: number | null }>("SELECT value::float8 a FROM purchase_orders WHERE id=$1", [s.subject_id]))[0]?.a;
    const cands = await query<{ id: number; cand: number }>("SELECT id, candidate_id cand FROM match_suggestions WHERE kind=$1 AND subject_id=$2 AND status='pending'", [s.kind, s.subject_id]);
    const scored: { id: number; cand: number; r: number }[] = [];
    for (const c of cands) {
      const qs = await query<{ t: number }>("SELECT sum(l.qty*l.unit_price)::float8 t FROM quotes q JOIN quote_lines l ON l.quote_id=q.id WHERE q.enquiry_id=$1 AND NOT q.is_test AND q.status<>'rejected' GROUP BY q.id", [c.cand]);
      let best = 9;
      if (amt) for (const q of qs) for (const k of [1, 1.18]) best = Math.min(best, Math.abs(amt - q.t * k) / amt);
      scored.push({ ...c, r: best });
    }
    scored.sort((a, b) => a.r - b.r);
    const win = scored[0] && scored[0].r <= 0.12 && (!scored[1] || scored[1].r > 0.12) ? scored[0] : null;
    if (win) {
      if (s.kind === "invoice") {
        const was = (await query<{ e: number }>("SELECT enquiry_id e FROM invoices WHERE id=$1", [s.subject_id]))[0]?.e ?? null;
        await run("UPDATE invoices SET enquiry_id=$2 WHERE id=$1", [s.subject_id, win.cand]);
        await run("UPDATE payments SET enquiry_id=$2 WHERE invoice_id=$1", [s.subject_id, win.cand]);
        await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('invoice',$1,$2,$3,'amount matches the quotation')", [s.subject_id, was, win.cand]);
      } else {
        const was = (await query<{ e: number }>("SELECT enquiry_id e FROM purchase_orders WHERE id=$1", [s.subject_id]))[0]?.e ?? null;
        await run("UPDATE purchase_orders SET enquiry_id=$2 WHERE id=$1", [s.subject_id, win.cand]);
        if (was) await run("UPDATE emails SET enquiry_id=$2 WHERE enquiry_id=$1 AND classification='po'", [was, win.cand]);
        await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('po',$1,$2,$3,'amount matches the quotation')", [s.subject_id, was, win.cand]);
      }
      await run("UPDATE match_suggestions SET status=CASE WHEN id=$3 THEN 'confirmed' ELSE 'rejected' END WHERE kind=$1 AND subject_id=$2 AND status='pending'", [s.kind, s.subject_id, win.id]);
      moved++;
    } else {
      await run("UPDATE match_suggestions SET status='rejected' WHERE kind=$1 AND subject_id=$2 AND status='pending'", [s.kind, s.subject_id]);
      kept++;
    }
  }
  console.log(`items ${subs.length}: moved to the matching enquiry ${moved}, left where they were ${kept}`);
  process.exit(0);
})();
