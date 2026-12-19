"use server";
import { redirect } from "next/navigation";
import { one, run } from "./db";
import { clearCache } from "./cache";

/** The industry of a company, set from the company folder; stays in the folder afterwards. */
export async function setIndustryDesk(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const ind = String(f.get("industry") ?? "").trim();
  if (Number.isInteger(id)) { await run("UPDATE clients SET industry=$2, industry_src='manual' WHERE id=$1", [id, ind || null]); clearCache(); }
  redirect(`/desk/companies/${id}`);
}

const txt = (f: FormData, k: string, max = 400) => String(f.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Everything about a company that can be typed, saved in one go from the company folder: name, industry, market, served from, address, city, state, GST number, party code, notes. */
export async function saveCompanyDesk(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  if (!Number.isInteger(id)) redirect("/desk/companies");
  const back = (q: string) => redirect(`/desk/companies/${id}?${q}`);
  const cur = await one<{ name: string; in_tally: boolean; tally_name: string | null }>("SELECT name, in_tally, tally_name FROM clients WHERE id=$1", [id]);
  if (!cur) redirect("/desk/companies");

  const name = txt(f, "name", 200);
  if (name.length < 2) back("err=" + encodeURIComponent("The company name cannot be empty."));
  const gst = txt(f, "gst_no", 30).toUpperCase().replace(/\s+/g, "");
  if (gst && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gst)) back("err=" + encodeURIComponent(`"${gst}" is not a valid GST number (15 characters, for example 24ABCDE1234F1Z5). Nothing was saved.`));
  const market = ["Domestic", "Export"].includes(txt(f, "market")) ? txt(f, "market") : "";
  const served = ["Ahmedabad", "Ghaziabad"].includes(txt(f, "served")) ? txt(f, "served") : "";
  const address = String(f.get("address") ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 500);

  // a renamed company keeps its Tally spelling, so the match with Tally survives
  await run(
    `UPDATE clients SET name=$2, name_ok=true, tally_name=COALESCE(tally_name, CASE WHEN in_tally AND name<>$2 THEN name END),
       industry=$3, industry_src=CASE WHEN COALESCE(industry,'')<>COALESCE($3,'') THEN 'manual' ELSE industry_src END,
       market_type=$4, serviced_from=$5, address=$6, city=$7, state=$8, gst_no=$9, party_code=$10, notes=$11, aka=$12 WHERE id=$1`,
    [id, name, txt(f, "industry", 80) || null, market || null, served || null, address || null, txt(f, "city", 80) || null, txt(f, "state", 60) || null, gst || null, txt(f, "party_code", 40) || null, String(f.get("notes") ?? "").trim().slice(0, 1000) || null, txt(f, "aka", 120) || null]);
  clearCache();
  redirect(`/desk/companies/${id}?saved=1#save-details`);
}
