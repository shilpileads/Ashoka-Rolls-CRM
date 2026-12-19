"use server";
import { redirect } from "next/navigation";
import { removeQuotesOfEnquiries } from "./quoteNo";
import { one, run } from "./db";
import { mergeClients } from "./tally";

/** Correct a company's industry by hand; the app never overwrites a hand-set value. */
export async function setIndustry(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const ind = String(f.get("industry") ?? "").trim();
  await run("UPDATE clients SET industry=$2, industry_src='manual' WHERE id=$1", [id, ind || null]);
  redirect(`/clients/${id}`);
}

/** Give every enquiry of a company the same sales manager (blank clears it). */
export async function setCompanyManager(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const m = String(f.get("manager") ?? "");
  const mid = m === "" ? null : parseInt(m, 10);
  await run("UPDATE enquiries SET sales_manager_id=$2 WHERE client_id=$1 AND duplicate_of IS NULL", [id, mid]);
  redirect(`/clients/${id}`);
}

/** Rename a company by hand. The Tally ledger name (tally_name) is left alone: it must keep matching Tally. */
export async function renameClient(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const name = String(f.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!Number.isFinite(id) || name.length < 2) redirect(`/clients/${id}`);
  const cur = await one<{ name: string; tally_name: string | null; in_tally: boolean }>("SELECT name, tally_name, in_tally FROM clients WHERE id=$1", [id]);
  if (cur && cur.name !== name) {
    // keep the old Tally spelling so the Tally match survives the rename
    await run("UPDATE clients SET name=$2, name_ok=true, tally_name=COALESCE(tally_name, CASE WHEN in_tally THEN name END) WHERE id=$1", [id, name]);
  }
  redirect(`/clients/${id}`);
}

/** Other names a company is known by (legal name, old name, a client's spelling). */
export async function addAlias(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const alias = String(f.get("alias") ?? "").trim().replace(/\s+/g, " ");
  if (Number.isFinite(id) && alias.length >= 2) await run("INSERT INTO client_aliases (client_id, alias) SELECT $1,$2 WHERE lower($2) <> (SELECT lower(name) FROM clients WHERE id=$1) ON CONFLICT DO NOTHING", [id, alias]);
  redirect(`/clients/${id}`);
}
export async function removeAlias(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  await run("DELETE FROM client_aliases WHERE id=$1 AND client_id=$2", [parseInt(String(f.get("alias_id")), 10), id]);
  redirect(`/clients/${id}`);
}
/** Make the typed company part of this one: contacts, enquiries, jobwork, mail all move here and its name becomes another name of this company. */
export async function mergeIntoThis(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const name = String(f.get("other") ?? "").trim();
  const other = name ? await one<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1) AND id<>$2 AND NOT hidden LIMIT 1", [name, id]) : undefined;
  if (!other) redirect(`/clients/${id}?merge=${encodeURIComponent("No other company with exactly that name.")}`);
  await mergeClients(other.id, id);
  redirect(`/clients/${id}?merge=${encodeURIComponent(`Merged "${name}" into this company.`)}`);
}

/** Park a lead (dormant), call it lost, or bring it back to active. Empty = let the app decide from its last activity. */
/** Park open enquiries as dormant (or reopen them). Ticked rows come in as repeated `pick` fields. */
export async function setDormant(f: FormData) {
  const ids = f.getAll("pick").map((x) => parseInt(String(x), 10)).filter((x) => Number.isFinite(x));
  const dormant = f.get("to") === "dormant";
  if (ids.length) await run("UPDATE enquiries SET dormant=$2 WHERE id = ANY($1::int[])", [ids, dormant]);
  const back = String(f.get("back") ?? "/");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/");
}

/** Sets an enquiry's stage from the list. Lost needs a reason. Delete and hide are soft: nothing is erased. */
export async function setEnquiryStatus(id: number, op: string, reason?: string, note?: string): Promise<{ error?: string }> {
  if (!Number.isFinite(id)) return { error: "No enquiry" };
  if (op === "toquote") {
    await run("UPDATE enquiries SET status='open', stage='enquiry', dormant=false, with_mgr=false, lost_reason=NULL WHERE id=$1", [id]);
  } else if (op === "withmgr") {
    await run("UPDATE enquiries SET status='open', stage=CASE WHEN stage IN ('enquiry','lost') THEN 'quoted' ELSE stage END, dormant=false, with_mgr=true, lost_reason=NULL WHERE id=$1", [id]);
  } else if (op === "quoted") {
    await run("UPDATE enquiries SET status='open', stage=CASE WHEN stage IN ('enquiry','lost') THEN 'quoted' ELSE stage END, dormant=false, with_mgr=false, lost_reason=NULL WHERE id=$1", [id]);
    await run("UPDATE quotes SET status='sent', sent_at=COALESCE(sent_at, now()), sent_via=COALESCE(sent_via,'manual') WHERE enquiry_id=$1 AND status='with_manager'", [id]);
  } else if (op === "po") {
    await run("UPDATE enquiries SET status='won', stage=CASE WHEN stage IN ('enquiry','quoted','revised','lost') THEN 'po' ELSE stage END, dormant=false, with_mgr=false, lost_reason=NULL WHERE id=$1", [id]);
  } else if (op === "dormant") {
    await run("UPDATE enquiries SET dormant=true WHERE id=$1", [id]);
  } else if (op === "lost") {
    const r = (reason ?? "").trim();
    if (!r) return { error: "Pick a reason first." };
    const text = note && note.trim() ? `${r} — ${note.trim()}` : r;
    await run("UPDATE enquiries SET status='lost', stage='lost', dormant=false, lost_reason=$2 WHERE id=$1", [id, text]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Marked lost',$2)", [id, text.slice(0, 200)]);
  } else if (op === "delete") {
    await run("UPDATE enquiries SET duplicate_of=id WHERE id=$1", [id]);
    await removeQuotesOfEnquiries([id]);   // its quotations go with it
  } else if (op === "hide") {
    await run("UPDATE clients SET hidden=true, manual_hidden=true WHERE id=(SELECT client_id FROM enquiries WHERE id=$1)", [id]);
  } else return { error: "Unknown action" };
  return {};
}

/** One bar for the ticked rows: dormant / reopen / lost (reason required) / delete the enquiry / hide the company. Deletes are soft: nothing is erased. */
export async function bulkEnquiries(f: FormData) {
  const ids = f.getAll("pick").map((x) => parseInt(String(x), 10)).filter((x) => Number.isFinite(x));
  const op = String(f.get("op") ?? "");
  const rawBack = String(f.get("back") ?? "/");
  const back = rawBack.startsWith("/") && !rawBack.startsWith("//") ? rawBack : "/";
  const withErr = (msg: string) => redirect(back + (back.includes("?") ? "&" : "?") + "err=" + encodeURIComponent(msg));
  if (!ids.length) withErr("Tick at least one row first.");
  if (op === "dormant" || op === "open") {
    await run("UPDATE enquiries SET dormant=$2 WHERE id = ANY($1::int[])", [ids, op === "dormant"]);
  } else if (op === "lost") {
    const reason = String(f.get("reason") ?? "").trim(), note = String(f.get("note") ?? "").trim();
    if (!reason) withErr("Pick a reason before marking lost.");
    const text = note ? `${reason} — ${note}` : reason;
    await run("UPDATE enquiries SET status='lost', stage='lost', dormant=false, lost_reason=$2 WHERE id = ANY($1::int[])", [ids, text]);
    await run("INSERT INTO activity (enquiry_id, action, detail) SELECT id, 'Marked lost', $2 FROM unnest($1::int[]) AS id", [ids, text.slice(0, 200)]);
  } else if (op === "delete") {
    await run("UPDATE enquiries SET duplicate_of=id WHERE id = ANY($1::int[])", [ids]); // hidden everywhere
    await removeQuotesOfEnquiries(ids);   // their quotations go with them
  } else if (op === "hide_company") {
    await run("UPDATE clients SET hidden=true, manual_hidden=true WHERE id IN (SELECT client_id FROM enquiries WHERE id = ANY($1::int[]))", [ids]);
  }
  redirect(back);
}

export async function setLeadBucket(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const raw = String(f.get("bucket") ?? "");
  const bucket = ["active", "dormant", "lost"].includes(raw) ? raw : null;
  await run("UPDATE clients SET lead_bucket=$2 WHERE id=$1 AND NOT in_tally", [id, bucket]);
  const back = String(f.get("back") ?? "/clients?tally=out");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/clients?tally=out");
}
