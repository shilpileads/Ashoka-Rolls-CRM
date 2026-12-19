"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";
import { clearCache } from "./cache";
import { binEnquiry } from "./binActions";
import { setEnquiryStatus } from "./leadActions";
import { queue } from "./checkup";

const num = (f: FormData, k: string) => { const n = parseInt(String(f.get(k) ?? ""), 10); return Number.isFinite(n) ? n : null; };

/** One button on the check-up screen. After a decision it moves on to the next enquiry; "refile" stays on the same one. */
export async function checkupAct(f: FormData) {
  const id = num(f, "id"); const op = String(f.get("op") ?? ""); const flag = String(f.get("flag") ?? "");
  if (id == null) redirect("/checkup");
  const back = (to: number | null) => redirect(`/checkup${to ? `?i=${to}` : ""}${flag ? `${to ? "&" : "?"}flag=${flag}` : ""}`);
  if (op === "refile") {
    const mid = String(f.get("mid") ?? "");
    const m = await one<{ classification: string }>("SELECT classification FROM emails WHERE gmail_msg_id=$1 AND enquiry_id=$2", [mid, id]);
    if (m) { await run("UPDATE emails SET classification='quotation' WHERE gmail_msg_id=$1 AND enquiry_id=$2", [mid, id]); await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Mail refiled as quotation',$2)", [id, `was ${m.classification}`]).catch(() => undefined); }
    clearCache(); revalidatePath("/checkup"); back(id);
  }
  // find where to go next before the list changes
  const list = await queue(); const at = list.findIndex((x) => x.id === id);
  const rest = list.filter((x, i) => i !== at && (!flag || x.flags.includes(flag)));
  const next = (at >= 0 ? list.slice(at + 1).find((x) => !flag || x.flags.includes(flag)) : null) ?? rest[0] ?? null;
  if (op === "skip") back(next?.id ?? null);
  if (op === "reviewed") await run("UPDATE enquiries SET reviewed_at=COALESCE(reviewed_at, now()) WHERE id=$1", [id]);
  else if (op === "lost") { const r = await setEnquiryStatus(id, "lost", String(f.get("reason") ?? "No response from client")); if (r.error) redirect(`/checkup?i=${id}&err=${encodeURIComponent(r.error)}`); await run("UPDATE enquiries SET reviewed_at=COALESCE(reviewed_at, now()) WHERE id=$1", [id]); }
  else if (op === "dormant") { await setEnquiryStatus(id, "dormant"); await run("UPDATE enquiries SET reviewed_at=COALESCE(reviewed_at, now()) WHERE id=$1", [id]); }
  else if (op === "toquote") { await setEnquiryStatus(id, "toquote"); }
  else if (op === "bin") {
    const has = await one<{ n: number }>("SELECT ((SELECT count(*) FROM quotes WHERE enquiry_id=$1)+(SELECT count(*) FROM purchase_orders WHERE enquiry_id=$1)+(SELECT count(*) FROM proforma_invoices WHERE enquiry_id=$1)+(SELECT count(*) FROM invoices WHERE enquiry_id=$1))::int AS n", [id]);
    if ((has?.n ?? 0) > 0) redirect(`/checkup?i=${id}&err=${encodeURIComponent("It has a quotation or order papers, so it is not binned here. Open it to decide.")}`);
    await binEnquiry(id);
  }
  clearCache(); revalidatePath("/checkup");
  back(op === "toquote" ? id : next?.id ?? null);
}
