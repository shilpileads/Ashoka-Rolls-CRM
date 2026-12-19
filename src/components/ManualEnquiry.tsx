"use client";
import { useRef, useState } from "react";
import DraftEnquiry from "@/components/DraftEnquiry";
import type { RollOptions } from "@/lib/rollOptions";

type RollInit = Record<string, unknown>;
interface Up { name: string; path: string; href: string | null }
interface Props {
  managers: { id: number; name: string }[]; options: RollOptions; clientNames: string[]; sources: string[];
  action: (f: FormData) => void | Promise<void>; today: string; err?: string; presetCompany?: string;
}

/** The enquiry typed by hand: paste what the client sent, attach the drawings, press Read, and the form below fills itself in like it does for a mail. */
export default function ManualEnquiry({ managers, options, clientNames, sources, action, today, err, presetCompany }: Props) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Up[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [ver, setVer] = useState(0);
  const [asks, setAsks] = useState<{ q: string; must: boolean; options?: string[] }[]>([]);
  const [answer, setAnswer] = useState("");
  const [read, setRead] = useState<{ rolls: RollInit[]; type: string; kind: string; company: string; clientRef: string; city?: string | null; state?: string | null; manager?: string | null; date?: string | null; source?: string | null; terms?: { delivery?: string | null; payment?: string | null; validity?: string | null } | null; contact?: { name?: string | null; email?: string | null; phone?: string | null } }>({ rolls: [], type: "jobwork", kind: "", company: presetCompany ?? "", clientRef: "" });
  const pick = useRef<HTMLInputElement>(null);

  const upload = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setBusy("Uploading…"); const fd = new FormData(); [...list].forEach((f) => fd.append("files", f));
    try {
      const r = await fetch("/api/draft/upload", { method: "POST", body: fd }); const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Upload failed");
      const all = [...files, ...(j.files as Up[])]; setFiles(all); setNote(`${j.files.length} file(s) added. Reading it now…`);
      await readIt(undefined, all);
    } catch (e) { setNote(String((e as Error).message)); } finally { setBusy(""); }
  };
  /** What is still missing from what was read. "must" ones block saving; the others can be skipped when the client has not said. */
  const missing = (j: { company?: string; rolls: RollInit[]; contact?: { name?: string | null; email?: string | null; phone?: string | null } }) => {
    const out: { q: string; must: boolean; options?: string[] }[] = [];
    if (!j.company || !String(j.company).trim()) out.push({ q: "Which company is this enquiry from?", must: true });
    if (!j.rolls.length) out.push({ q: "What do they want? Tell me the rollers, how many, the coating and the size.", must: true });
    j.rolls.forEach((r, i) => {
      const name = String(r.roll_type ?? "").trim();
      const label = `Roll ${i + 1}${name ? ` (${name})` : ""}`;
      if (!name) { out.push({ q: `${label}: which roller is it?`, must: true }); return; }
      const rows = options.rateRows[Object.keys(options.rateRows).find((k) => k.toLowerCase() === name.toLowerCase()) ?? ""] ?? [];
      if (!r.coating && !r.our_coating && String(read.type) !== "new_roll") out.push({ q: `${label}: which coating?`, must: false, options: rows.map((x) => x.coating) });
      if (!r.dia || !r.fl) out.push({ q: `${label}: what size? Diameter x face length in mm.`, must: false });
    });
    // only what blocks the enquiry is asked: coating, size and contact are on the form, and a drawing fills the first two when it is read
    return out.filter((x) => x.must);
  };
  const STOP = new Set(["ltd", "limited", "pvt", "private", "llp", "the", "and", "co", "company", "india", "of"]);
  const toks = (x: string) => x.toLowerCase().replace(/\(.*?\)/g, (m) => " " + m.slice(1, -1) + " ").split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
  /** The AI writes the company as the client wrote it; pick the company we already have that it most likely means. */
  const matchCompany = (name: string) => {
    if (!name || clientNames.some((c) => c.toLowerCase() === name.toLowerCase())) return name;
    const want = toks(name); if (!want.length) return name;
    let best = { n: "", s: 0 };
    for (const c of clientNames) { const have = new Set(toks(c)); if (!have.size) continue; const sc = want.filter((w) => have.has(w)).length / Math.max(want.length, have.size); if (sc > best.s) best = { n: c, s: sc }; }
    return best.s >= 0.6 ? best.n : name;
  };
  const readIt = async (withText?: string, withFiles?: Up[]) => {
    setBusy("Reading…");
    const body = withText ?? text;
    try {
      const r = await fetch("/api/draft/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: body, files: (withFiles ?? files).map((f) => ({ name: f.name, path: f.path })) }) });
      const j = await r.json(); if (j.company) j.company = matchCompany(String(j.company)); setRead(j); setVer((v) => v + 1);
      setAsks(missing(j));
      setNote(j.rolls.length ? `Filled the form from what you typed (${j.rolls.length} roll line${j.rolls.length > 1 ? "s" : ""}). Read through it, change anything, then press Save enquiry.` : "No roll lines found in the text. Fill them in below.");
    } catch (e) { setNote(String((e as Error).message)); } finally { setBusy(""); }
  };
  const answerIt = async (say?: string) => {
    const add = (say ?? answer).trim();
    if (!add) return;
    const combined = `${text}\n${add}`.trim();
    setText(combined); setAnswer("");
    await readIt(combined);
  };
  /** "pr sinha" / "P. R. Sinha" -> the manager with that name */
  const letters = (x: string) => x.toLowerCase().replace(/[^a-z]/g, "");
  const managerIdOf = (name?: string | null) => {
    if (!name) return "";
    const w = letters(name); if (!w) return "";
    const hit = managers.find((m) => letters(m.name) === w) ?? managers.find((m) => letters(m.name).includes(w) || w.includes(letters(m.name)));
    return hit ? String(hit.id) : "";
  };
  const sourceOf = (src?: string | null) => {
    if (!src) return "Email";
    const s = src.toLowerCase();
    return sources.find((x) => x.toLowerCase().startsWith(s)) ?? "Email";
  };
  const hidden = (
    <>
      <input type="hidden" name="pasted_text" value={text} />
      <input type="hidden" name="terms_hint" value={read.terms && (read.terms.delivery || read.terms.payment || read.terms.validity) ? JSON.stringify(read.terms) : ""} />
      <input type="hidden" name="file_count" value={files.length} />
      {files.map((f, i) => (<span key={f.path}><input type="hidden" name={`file_${i}_path`} value={f.path} /><input type="hidden" name={`file_${i}_name`} value={f.name} /></span>))}
    </>
  );
  return (
    <div className="space-y-4">
      <div>
        <div className="rounded-xl border border-stone-300 bg-white p-3">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-900">What the client sent (optional): paste it, attach the drawings, then press Read</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Paste the email or WhatsApp message here…" className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-[13px]" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input ref={pick} type="file" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
            <button type="button" onClick={() => pick.current?.click()} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold hover:border-stone-600">+ Attach drawings / files</button>
            <button type="button" onClick={() => readIt()} disabled={!!busy || (!text.trim() && !files.length)} className="rounded-md bg-sky-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-sky-700 disabled:opacity-40">Read it with AI</button>
            {busy && <span className="text-[12px] text-stone-600">{busy}</span>}
          </div>
          {files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
              {files.map((f) => (
                <span key={f.path} className="flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1">
                  {f.href ? <a href={f.href} target="_blank" className="font-medium text-stone-900 hover:text-red-700">📎 {f.name}</a> : f.name}
                  <button type="button" onClick={() => setFiles((p) => p.filter((x) => x.path !== f.path))} className="text-red-700">✕</button>
                </span>
              ))}
            </div>
          )}
          {note && <div className="mt-2 rounded-md bg-sky-50 px-2.5 py-1.5 text-[12px] text-sky-950">{note}</div>}
          {asks.length > 0 && (
            <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-950">
              <div className="font-semibold">The AI could not find these. Answer below, or just fill them in on the form:</div>
              <ul className="mt-1 space-y-1.5">
                {asks.map((a) => (
                  <li key={a.q}>{a.q}{!a.must && <span className="text-amber-700"> (optional, skip if the client has not said)</span>}
                    {a.options && a.options.length > 0 && <span className="ml-2 inline-flex flex-wrap gap-1.5">{a.options.map((o) => <button key={o} type="button" disabled={!!busy} onClick={() => answerIt(`${a.q.split(":")[0]}: coating ${o}`)} className="rounded-full border border-amber-400 bg-white px-2.5 py-0.5 text-xs font-semibold hover:bg-amber-100">{o}</button>)}</span>}
                  </li>
                ))}
              </ul>
              <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={2} placeholder="Type the answers here (one message is fine). You can add more rollers or details in the same message." className="mt-2 w-full rounded-md border border-amber-300 bg-white px-2.5 py-2 text-[13px]" />
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button type="button" disabled={!!busy || !answer.trim()} onClick={() => answerIt()} className="rounded-md bg-red-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-40">Continue</button>
                <button type="button" disabled={!!busy} onClick={() => setAsks([])} className="rounded-md border border-amber-400 bg-white px-3 py-1.5 text-[13px] font-semibold hover:bg-amber-100">Fine, I will check the form myself</button>
              </div>
            </div>
          )}
        </div>
      </div>
      <div>
        {err && <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{err}</div>}
        <div className="rounded-xl border border-stone-300 bg-white p-4">
          <DraftEnquiry key={ver} autoRead mid="" subject={text.split("\n").find((l) => l.trim())?.trim().slice(0, 120) ?? ""} clientId={null} clientName={null} guessCompany={read.company}
            defaults={{ clientRef: read.clientRef, date: read.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(read.date) ? read.date : today, work: read.type, kind: read.kind, managerId: managerIdOf(read.manager) }}
            preset={{ city: read.city ?? null, state: read.state ?? null }}
            managers={managers} options={options} rolls={read.rolls} action={action}
            manual={{ clientNames, sources, defaultSource: sourceOf(read.source), contact: read.contact }} cancelHref="/" extra={hidden} />
        </div>
      </div>
    </div>
  );
}
