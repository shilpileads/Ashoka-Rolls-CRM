"use server";
import { redirect } from "next/navigation";
import { one, run } from "./db";
import { mapTally, mergeClients } from "./tally";

export async function runTallyMapping() {
  const r = await mapTally();
  redirect(`/tally?ran=${encodeURIComponent(JSON.stringify(r))}`);
}

/** The app company and the Tally party are the same business: fold the app company into the Tally one. */
export async function confirmSame(f: FormData) {
  const sug = await one<{ id: number; tally_client_id: number; candidate_client_id: number }>(
    "SELECT id, tally_client_id, candidate_client_id FROM tally_suggestions WHERE id=$1", [parseInt(String(f.get("id")), 10)]);
  if (sug) {
    await mergeClients(sug.candidate_client_id, sug.tally_client_id);
  }
  redirect(backTo(f));
}

export async function notSame(f: FormData) {
  await run("UPDATE tally_suggestions SET status='rejected' WHERE id=$1", [parseInt(String(f.get("id")), 10)]);
  redirect(backTo(f));
}

const backTo = (f: FormData) => {
  const b = String(f.get("back") ?? "");
  return b.startsWith("/") && !b.startsWith("//") ? b : "/tally";
};

/** A name that is not a company with its own identity: fold it into the company chosen by name. */
export async function assignCompany(f: FormData) {
  const from = parseInt(String(f.get("id")), 10);
  const target = String(f.get("target") ?? "").trim();
  const to = target ? await one<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1) AND id<>$2 AND NOT hidden LIMIT 1", [target, from]) : undefined;
  if (to) await mergeClients(from, to.id);
  redirect(backTo(f));
}

/** Not a company at all (portal, bank, spam): hide it, keeping its mail. */
export async function hideNonCompany(f: FormData) {
  await run("UPDATE clients SET manual_hidden=true, hidden=true WHERE id=$1", [parseInt(String(f.get("id")), 10)]);
  redirect(backTo(f));
}

/** It is a real company, just not billed yet: keep it as a lead. */
export async function keepAsLead(f: FormData) {
  await run("UPDATE clients SET not_a_company=false, hidden=false, name_ok=true, manual_hidden=false WHERE id=$1", [parseInt(String(f.get("id")), 10)]);
  redirect(backTo(f));
}
