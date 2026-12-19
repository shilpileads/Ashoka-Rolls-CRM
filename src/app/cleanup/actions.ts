"use server";

import { redirect } from "next/navigation";
import { removeJunk } from "@/lib/cleanup";

export async function removeTicked(f: FormData) {
  const ids = f.getAll("id").map((x) => parseInt(String(x), 10)).filter((n) => Number.isFinite(n));
  if (!ids.length) redirect("/cleanup?done=0");
  const r = await removeJunk(ids);
  redirect(`/cleanup?done=${r.removed}&skipped=${r.skipped}`);
}
