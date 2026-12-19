"use client";
import { useRef, useState } from "react";

export interface EnqEdit { managerId: number | null; managers: { id: number; name: string }[]; dateIso: string | null }
interface Item { id: number; name: string; in_tally: boolean; city: string | null; state: string | null }

// The enquiry's own fields, edited right on the costing sheet. Each one saves on the enquiry itself, so the dashboard, the costing sheet and the quotation all follow.
// The sheet keeps its own copy of the values while it is open, so after a change the page is reloaded to show the enquiry as it now is.
const reload = () => window.location.reload();
async function post(url: string, body: object): Promise<string | null> {
  try { const j = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(); return j.error ?? null; } catch { return "Could not save."; }
}

/** The company: shows its name; type to search the companies already in the app (Tally clients and leads), pick one to move this enquiry to it, or use the typed name as a new lead. */
export function CompanyField({ enquiryId, name, onlyTally, autoFocus }: { enquiryId: number; name: string; onlyTally?: boolean; autoFocus?: boolean }) {
  const [q, setQ] = useState(name), [items, setItems] = useState<Item[]>([]), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), seq = useRef(0);
  const type = (v: string) => {
    setQ(v); setErr(""); setOpen(true); clearTimeout(timer.current);
    if (v.trim().length < 3) { setItems([]); return; }
    timer.current = setTimeout(async () => {
      const my = ++seq.current;
      try { const j = (await (await fetch(`/api/company-suggest?q=${encodeURIComponent(v.trim())}`)).json()) as { items: Item[] }; if (my === seq.current) setItems((j.items ?? []).filter((x) => !onlyTally || x.in_tally)); } catch { /* no list this time */ }
    }, 200);
  };
  const go = async (body: { clientId?: number; name?: string }, label: string) => {
    if (!window.confirm(`Move this enquiry to ${label}?\n\nIts costing sheet and quotation will show this company. Its old contact and address are cleared.`)) { setQ(name); setOpen(false); return; }
    setBusy(true); setErr("");
    const e = await post("/api/enquiry/company", { enquiry: enquiryId, ...body });
    if (e) { setErr(e); setBusy(false); return; }
    reload();
  };
  const typed = q.trim().replace(/^m\/s\.?\s*/i, "");
  const changed = typed.length >= 3 && typed.toLowerCase() !== name.trim().toLowerCase();
  return (
    <div style={{ position: "relative" }}>
      <input type="text" autoComplete="off" autoFocus={autoFocus} value={q} placeholder={onlyTally ? "type the company as it is in Tally" : "type the company name"} className={name.trim() ? "" : "miss"} disabled={busy}
        onFocus={() => { if (items.length) setOpen(true); }} onChange={(e) => type(e.target.value)} onBlur={() => setTimeout(() => { setOpen(false); }, 200)} />
      {open && (changed || onlyTally) && (items.length > 0 || !onlyTally) ? (
        <div style={{ position: "absolute", zIndex: 40, left: 0, top: "100%", minWidth: 340, background: "#fff", color: "#111", border: "1px solid #777", borderRadius: 8, boxShadow: "0 6px 20px rgba(0,0,0,.28)", maxHeight: 320, overflow: "auto", font: "13px Arial, sans-serif" }}>
          {items.length ? <div style={{ padding: "6px 10px", fontSize: 11.5, color: "#555", background: "#f4f4f4", borderBottom: "1px solid #ddd" }}>Already in the app: pick it so it is not made twice</div> : null}
          {items.map((it) => (
            <div key={it.id} onMouseDown={(ev) => { ev.preventDefault(); void go({ clientId: it.id }, it.name); }} style={{ padding: "7px 10px", cursor: "pointer", borderBottom: "1px solid #eee", display: "flex", gap: 8, alignItems: "center" }}>
              <b style={{ flex: 1 }}>{it.name}</b>
              <span style={{ fontSize: 11.5, color: "#666" }}>{[it.city, it.state].filter(Boolean).join(", ")}</span>
              <span style={{ fontSize: 11, fontWeight: 700, padding: "1px 7px", borderRadius: 9, background: it.in_tally ? "#d1fae5" : "#e0f2fe", color: it.in_tally ? "#065f46" : "#075985" }}>{it.in_tally ? "Client" : "Lead"}</span>
            </div>
          ))}
          {onlyTally ? null : <div onMouseDown={(ev) => { ev.preventDefault(); void go({ name: typed }, `"${typed}" (added as a new lead if it is not in the app)`); }} style={{ padding: "8px 10px", cursor: "pointer", fontWeight: 700, color: "#075985" }}>Not in the list: use &ldquo;{typed}&rdquo; as the company</div>}
        </div>
      ) : null}
      {err ? <div style={{ color: "#b91c1c", fontWeight: 700, fontSize: 12, marginTop: 2 }}>{err}</div> : null}
    </div>
  );
}

/** The sales manager: a list of Ashoka's sales managers; the choice is saved on the enquiry. */
export function ManagerField({ enquiryId, edit }: { enquiryId: number; edit: EnqEdit }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const change = async (v: string) => {
    setBusy(true); setErr("");
    const e = await post("/api/enquiry/details", { enquiry: enquiryId, sales_manager_id: v ? Number(v) : null });
    if (e) { setErr(e); setBusy(false); return; }
    reload();
  };
  return (
    <div>
      <select value={edit.managerId ?? ""} disabled={busy} onChange={(e) => void change(e.target.value)} className={edit.managerId == null ? "miss" : ""}>
        <option value="">Not assigned</option>
        {edit.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {err ? <div style={{ color: "#b91c1c", fontWeight: 700, fontSize: 12, marginTop: 2 }}>{err}</div> : null}
    </div>
  );
}

/** The day the enquiry came: a date box; the choice is saved on the enquiry. */
export function DateField({ enquiryId, edit }: { enquiryId: number; edit: EnqEdit }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const change = async (v: string) => {
    if (!v || v === edit.dateIso) return;
    setBusy(true); setErr("");
    const e = await post("/api/enquiry/details", { enquiry: enquiryId, enquiry_date: v });
    if (e) { setErr(e); setBusy(false); return; }
    reload();
  };
  return (
    <div>
      <input type="date" defaultValue={edit.dateIso ?? ""} disabled={busy} onBlur={(e) => void change(e.target.value)} onChange={(e) => { if (e.target.value && e.target.value.length === 10) void change(e.target.value); }} className={edit.dateIso ? "" : "miss"} />
      {err ? <div style={{ color: "#b91c1c", fontWeight: 700, fontSize: 12, marginTop: 2 }}>{err}</div> : null}
    </div>
  );
}

/** Client or lead. A client is a company that is in Tally: to make it a client, pick its Tally company (the enquiry moves to it); to make it a lead, confirm. */
export function KindField({ enquiryId, kind }: { enquiryId: number; kind: string }) {
  const [pick, setPick] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const isClient = /^client/i.test(kind);
  const change = async (v: string) => {
    setErr("");
    if (v === "Client" && !isClient) { setPick(true); return; }
    if (v === "Lead" && isClient) {
      if (!window.confirm("Mark this company as a lead?\n\nIt is in Tally as a client. Clients come from Tally, so the next Tally update may make it a client again.")) return;
      setBusy(true);
      const e = await post("/api/enquiry/details", { enquiry: enquiryId, client_kind: "lead" });
      if (e) { setErr(e); setBusy(false); return; }
      reload();
    }
  };
  return (
    <div>
      <select value={pick ? "Client" : isClient ? "Client" : "Lead"} disabled={busy} onChange={(e) => void change(e.target.value)}>
        <option>Client</option><option>Lead</option>
      </select>
      {pick ? (
        <div style={{ marginTop: 4, fontSize: 12.5 }}>
          A client is a company that is in Tally. Type its Tally name and pick it:
          <CompanyField enquiryId={enquiryId} name="" onlyTally autoFocus />
          <button type="button" onClick={() => setPick(false)} style={{ textDecoration: "underline", fontWeight: 700, marginTop: 2 }}>Cancel</button>
        </div>
      ) : null}
      {err ? <div style={{ color: "#b91c1c", fontWeight: 700, fontSize: 12, marginTop: 2 }}>{err}</div> : null}
    </div>
  );
}
