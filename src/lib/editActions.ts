"use server";
import { one, run } from "./db";

/** Fields that can be edited straight from the dashboard list. Anything not listed here is refused. */
const ENQ_TEXT: Record<string, string> = { client_ref: "client_ref", lost_reason: "lost_reason", jobwork_types: "jobwork_types" };
const ROLL_TEXT = new Set(["roll_type", "coating"]);
const ROLL_NUM = new Set(["qty", "dia", "fl"]);

export async function updateEnquiryField(id: number, field: string, raw: string): Promise<{ error?: string }> {
  if (!Number.isFinite(id)) return { error: "No enquiry" };
  const v = (raw ?? "").trim();
  const text = v === "" ? null : v;

  if (field === "remarks") {
    // keep the system's "From email: …" trail, change only the human note
    const cur = await one<{ remarks: string | null }>("SELECT remarks FROM enquiries WHERE id=$1", [id]);
    const trail = /\s*\|?\s*(From email:.*)$/i.exec(cur?.remarks ?? "")?.[1];
    const next = [text, trail].filter(Boolean).join(" | ") || null;
    await run("UPDATE enquiries SET remarks=$2 WHERE id=$1", [id, next]);
  } else if (field in ENQ_TEXT) {
    await run(`UPDATE enquiries SET ${ENQ_TEXT[field]}=$2 WHERE id=$1`, [id, text]);
  } else if (field === "source") {
    // how the enquiry reached us; anything but "no enquiry received" means the enquiry is accounted for
    const none = /^no enquiry/i.test(v);
    await run("UPDATE enquiries SET source=$2, no_enquiry_on_file=$3 WHERE id=$1", [id, none ? "Quotation sent (no enquiry mail found)" : text, none]);
  } else if (field === "enquiry_type") {
    if (v !== "jobwork" && v !== "new_roll") return { error: "Pick Jobwork or New roll" };
    await run("UPDATE enquiries SET enquiry_type=$2, work_known=true WHERE id=$1", [id, v]);
  } else if (field === "sales_manager_id") {
    const n = v === "" ? null : parseInt(v, 10);
    if (v !== "" && !Number.isFinite(n)) return { error: "Bad manager" };
    await run("UPDATE enquiries SET sales_manager_id=$2 WHERE id=$1", [id, n]);
  } else if (field === "second_manager_id") {
    const n = v === "" ? null : parseInt(v, 10);
    if (v !== "" && !Number.isFinite(n)) return { error: "Bad manager" };
    const cur = await one<{ m: number | null }>("SELECT sales_manager_id AS m FROM enquiries WHERE id=$1", [id]);
    if (n !== null && cur?.m === n) return { error: "The second manager must be someone other than the main manager" };
    await run("UPDATE enquiries SET second_manager_id=$2 WHERE id=$1", [id, n]);
  } else if (field === "assigned_at") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: "Use a date" };
    await run("UPDATE enquiries SET assigned_at=$2::date WHERE id=$1 AND sales_manager_id IS NOT NULL", [id, v]);
  } else if (field === "enquiry_date" || field === "next_followup") {
    if (v !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: "Use a date" };
    if (field === "enquiry_date") {
      if (!v) return { error: "Received date can't be empty" };
      await run("UPDATE enquiries SET enquiry_date=$2::date, received_at=$2::date WHERE id=$1", [id, v]);
    } else await run("UPDATE enquiries SET next_followup=$2::date WHERE id=$1", [id, text]);
  } else if (field === "industry") {
    // the industry belongs to the company: change it there, so every enquiry of that company shows it
    const { INDUSTRIES } = await import("./industry");
    if (v !== "" && !(INDUSTRIES as readonly string[]).includes(v)) return { error: "Pick one of the industries in the list" };
    await run("UPDATE clients SET industry=$2 WHERE id=(SELECT client_id FROM enquiries WHERE id=$1)", [id, text]);
  } else if (field === "company") {
    if (!v) return { error: "Company name can't be empty" };
    await run("UPDATE clients SET name=$2 WHERE id=(SELECT client_id FROM enquiries WHERE id=$1)", [id, v]);
  } else if (ROLL_TEXT.has(field) || ROLL_NUM.has(field)) {
    let val: string | number | null = text;
    if (ROLL_NUM.has(field)) {
      const n = v === "" ? null : Number(v.replace(/,/g, ""));
      if (v !== "" && !Number.isFinite(n)) return { error: "Enter a number" };
      val = n;
    }
    // edits the first roll line; makes one if the enquiry has none
    const first = await one<{ id: number }>("SELECT id FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id LIMIT 1", [id]);
    if (first) await run(`UPDATE enquiry_rolls SET ${field}=$2 WHERE id=$1`, [first.id, val]);
    else await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, qty, ${field}) VALUES ($1,1,1,$2)`, [id, val]);
  } else return { error: "That field can't be edited here" };

  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Edited from the list',$2)", [id, `${field} → ${text ?? "(empty)"}`.slice(0, 200)]);
  return {};
}
