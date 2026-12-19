// One row per order, for every company:
//   A. Drive-copy duplicate POs (no number, a Google Drive link, same order as a real PO of the same company) and exact duplicate PO records are removed.
//   B. An enquiry that holds more than one quotation NUMBER is split: each quotation number gets its own enquiry (revisions stay together).
//   C. A PO with no quotation link, on an enquiry that has exactly one quotation number, is linked to that quotation (its latest live revision).
//   D. A PO with no quotation at all (nothing was sent) gets its own enquiry row; an enquiry never keeps more than one such PO. The PO's own mail and files go with it.
//   E. Challans not yet tied to an enquiry are tied to the PO nearest in date (within 10 days) of the same company.
// Invoices and payments are NOT moved (they stay where Tally put them).
// Usage: npx tsx scripts/row-per-order.ts            (dry run: does everything, prints the counts, then rolls back)
//        npx tsx scripts/row-per-order.ts --apply    (does it; undo data in data/row-per-order-undo-2026-11-05.json)
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";

(async () => {
  const apply = process.argv.includes("--apply");
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const undo: any = { deletedPOs: [], newEnquiries: [], movedPOs: [], linkedPOs: [], movedQuotes: [], movedRolls: [], movedMails: [], movedDocs: [], jobcards: [] };
  const n: Record<string, number> = { dupPOsRemoved: 0, enquiriesSplitByQuote: 0, quotesMoved: 0, posLinked: 0, posOwnRow: 0, challansLinked: 0 };
  const copyEnq = async (old: any, no: string, date: string, subject: string, stage: string, status: string) => {
    const r = (await q(`INSERT INTO enquiries (enquiry_no, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
        VALUES ($1,$2,$3,$4::date,$4::date,$5,$6,$7,$8,$9,$10) RETURNING id`, [no, old.client_id, old.contact_id, date, old.source, old.enquiry_type, subject, old.sales_manager_id, stage, status]))[0].id;
    undo.newEnquiries.push(r); return r;
  };
  await db.query("BEGIN");
  try {
    // ---------- A. duplicate POs
    const isDrive = (u: string | null) => !!u && /drivesdk|drive\.google|view\?usp/i.test(u);
    const pos = await q(`SELECT po.*, po.po_date::text pd, e.client_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id`);
    const byClient = new Map<number, any[]>(); for (const p of pos) (byClient.get(p.client_id) ?? byClient.set(p.client_id, []).get(p.client_id)!).push(p);
    const gone = new Set<number>();
    const DAY = 86400000;
    for (const list of byClient.values()) {
      const real = list.filter((p) => p.po_no && !/^Purchase Order/i.test(p.po_no) && !isDrive(p.pdf_url));
      for (const p of list) {
        if (gone.has(p.id)) continue;
        const placeholder = (!p.po_no || /^Purchase Order/i.test(p.po_no)) && isDrive(p.pdf_url) && !p.value;
        if (placeholder) {
          const twin = real.find((r) => r.id !== p.id && !gone.has(r.id) && r.pd && p.pd && Math.abs(Date.parse(r.pd) - Date.parse(p.pd)) <= 10 * DAY && (r.enquiry_id === p.enquiry_id || true));
          if (twin) { gone.add(p.id); p._why = `drive copy ${p.pd} ~ real PO ${twin.po_no} ${twin.pd}`; undo.deletedPOs.push(p); n.dupPOsRemoved++; }
        }
      }
      // exact duplicates: same number and date, one has the value and a real file
      const seen = new Map<string, any>();
      for (const p of list) {
        if (gone.has(p.id) || !p.po_no || /^Purchase Order/i.test(p.po_no)) continue;
        const k = p.po_no + "|" + p.pd;
        const o = seen.get(k);
        if (!o) { seen.set(k, p); continue; }
        const keep = (Number(o.value) || 0) >= (Number(p.value) || 0) && !isDrive(o.pdf_url) ? o : (isDrive(p.pdf_url) ? o : p);
        const drop = keep === o ? p : o; drop._why = `same number+date ${k}, kept value ${keep.value}`; gone.add(drop.id); undo.deletedPOs.push(drop); n.dupPOsRemoved++; seen.set(k, keep);
      }
    }
    for (const id of gone) await db.query("DELETE FROM purchase_orders WHERE id=$1", [id]);

    // ---------- B. split enquiries that hold more than one quotation number
    const quotes = await q(`SELECT q.id, q.quote_no, q.revision, q.quote_date::text qd, q.enquiry_id, q.status, q.sent_message_id FROM quotes q WHERE NOT q.is_test AND q.status<>'superseded' OR (NOT q.is_test AND q.status='superseded')`);
    const byEnq = new Map<number, any[]>(); for (const x of quotes) (byEnq.get(x.enquiry_id) ?? byEnq.set(x.enquiry_id, []).get(x.enquiry_id)!).push(x);
    for (const [eid, list] of byEnq) {
      const nums = [...new Set(list.map((x) => x.quote_no))];
      if (nums.length < 2) continue;
      const old = (await q("SELECT * FROM enquiries WHERE id=$1", [eid]))[0];
      // the number with the earliest date stays; each other number gets its own enquiry
      const ord = nums.map((no) => ({ no, d: list.filter((x) => x.quote_no === no).map((x) => x.qd).sort()[0] })).sort((a, b) => a.d.localeCompare(b.d));
      for (const o of ord.slice(1)) {
        const qs = list.filter((x) => x.quote_no === o.no);
        const ne = await copyEnq(old, "Q/" + qs[0].id, o.d, old.subject, "quoted", "open");
        for (const x of qs) {
          await db.query("UPDATE quotes SET enquiry_id=$2 WHERE id=$1", [x.id, ne]); undo.movedQuotes.push({ id: x.id, from: eid, to: ne }); n.quotesMoved++;
          const rolls = await q("SELECT DISTINCT r.id FROM quote_lines l JOIN enquiry_rolls r ON r.id=l.roll_id WHERE l.quote_id=$1 AND r.enquiry_id=$2", [x.id, eid]);
          for (const r of rolls) { await db.query("UPDATE enquiry_rolls SET enquiry_id=$2 WHERE id=$1", [r.id, ne]); undo.movedRolls.push({ id: r.id, from: eid, to: ne }); }
          if (x.sent_message_id) { const m = await q("SELECT gmail_msg_id FROM emails WHERE gmail_msg_id=$1 AND enquiry_id=$2", [x.sent_message_id, eid]); for (const e of m) { await db.query("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1", [e.gmail_msg_id, ne]); undo.movedMails.push({ id: e.gmail_msg_id, from: eid, to: ne }); } }
        }
        n.enquiriesSplitByQuote++;
      }
    }

    // ---------- C. POs without a quotation link, on an enquiry with exactly one quotation number
    const live = await q(`SELECT q.id, q.quote_no, q.revision, q.enquiry_id FROM quotes q WHERE NOT q.is_test AND q.status<>'superseded' ORDER BY q.revision DESC, q.id DESC`);
    const liveByEnq = new Map<number, any[]>(); for (const x of live) (liveByEnq.get(x.enquiry_id) ?? liveByEnq.set(x.enquiry_id, []).get(x.enquiry_id)!).push(x);
    const unlinked = await q("SELECT id, enquiry_id FROM purchase_orders WHERE quote_id IS NULL");
    for (const p of unlinked) {
      const l = liveByEnq.get(p.enquiry_id) ?? [];
      if (l.length && new Set(l.map((x) => x.quote_no)).size === 1) { await db.query("UPDATE purchase_orders SET quote_id=$2 WHERE id=$1", [p.id, l[0].id]); undo.linkedPOs.push(p.id); n.posLinked++; }
    }

    // ---------- D. POs with no quotation: one per row
    const left = await q(`SELECT po.id, po.po_no, po.pdf_url, po.po_date::text pd, po.enquiry_id, po.quote_id FROM purchase_orders po WHERE po.quote_id IS NULL ORDER BY po.enquiry_id, po.po_date NULLS FIRST, po.id`);
    const group = new Map<number, any[]>(); for (const p of left) (group.get(p.enquiry_id) ?? group.set(p.enquiry_id, []).get(p.enquiry_id)!).push(p);
    for (const [eid, list] of group) {
      const hasQuote = (liveByEnq.get(eid) ?? []).length > 0;
      // an enquiry with a quotation keeps none of its unlinked POs (they are separate orders); one without keeps the first
      const extra = hasQuote ? list : list.slice(1);
      if (!extra.length) continue;
      const old = (await q("SELECT * FROM enquiries WHERE id=$1", [eid]))[0];
      for (const p of extra) {
        const ne = await copyEnq(old, "PO/" + p.id, p.pd ?? old.enquiry_date, `PO ${p.po_no ?? ""}`.trim(), "po", "won");
        await db.query("UPDATE purchase_orders SET enquiry_id=$2 WHERE id=$1", [p.id, ne]); undo.movedPOs.push({ id: p.id, from: eid, to: ne }); n.posOwnRow++;
        if (p.pdf_url) {
          const ms = await q("SELECT DISTINCT a.email_key k FROM email_attachments a WHERE a.saved_path=$1", [p.pdf_url]);
          for (const m of ms) {
            const hit = await q("SELECT gmail_msg_id FROM emails WHERE gmail_msg_id=$1 AND enquiry_id=$2", [m.k, eid]);
            for (const e of hit) { await db.query("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1", [e.gmail_msg_id, ne]); undo.movedMails.push({ id: e.gmail_msg_id, from: eid, to: ne }); const d = await q("SELECT id FROM documents WHERE gmail_msg_id=$1 AND enquiry_id=$2", [e.gmail_msg_id, eid]); for (const x of d) { await db.query("UPDATE documents SET enquiry_id=$2 WHERE id=$1", [x.id, ne]); undo.movedDocs.push({ id: x.id, from: eid, to: ne }); } }
          }
        }
      }
    }

    // ---------- E. challans to the nearest PO of the same company (only those not tied to an enquiry yet)
    const allPos = await q("SELECT po.id, po.po_date::text d, po.enquiry_id, e.client_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE po.po_date IS NOT NULL");
    const posBy = new Map<number, any[]>(); for (const p of allPos) (posBy.get(p.client_id) ?? posBy.set(p.client_id, []).get(p.client_id)!).push(p);
    const jobs = await q("SELECT id, client_id, challan_in_date::text d FROM jobcards WHERE enquiry_id IS NULL AND client_id IS NOT NULL AND challan_in_date IS NOT NULL");
    for (const j of jobs) {
      let best: any = null, bd = 1e12;
      for (const p of posBy.get(j.client_id) ?? []) { const diff = Math.abs(Date.parse(j.d) - Date.parse(p.d)) / DAY; if (diff < bd) { bd = diff; best = p; } }
      if (best && bd <= 10) { await db.query("UPDATE jobcards SET po_id=$2, enquiry_id=$3 WHERE id=$1", [j.id, best.id, best.enquiry_id]); undo.jobcards.push({ id: j.id }); n.challansLinked++; }
    }

    console.log(apply ? "APPLIED" : "DRY RUN (rolled back)", JSON.stringify(n));
    console.log("sample removed POs:" + "\n" + undo.deletedPOs.slice(0, 12).map((p) => `#${p.id} po_no=${p.po_no} value=${p.value} ${p._why}`).join("\n"));
    console.log("new enquiries:", undo.newEnquiries.length, "| POs moved:", undo.movedPOs.length, "| mails moved:", undo.movedMails.length, "| rolls moved:", undo.movedRolls.length);
    if (apply) { await db.query("COMMIT"); fs.writeFileSync("../data/row-per-order-undo-2026-11-05.json", JSON.stringify(undo)); }
    else await db.query("ROLLBACK");
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
