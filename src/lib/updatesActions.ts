"use server";
import { revalidatePath } from "next/cache";
import { run } from "./db";

export async function markUpdatesSeen() {
  await run("UPDATE automap_log SET seen=true WHERE NOT seen");
  revalidatePath("/", "layout");
}

export async function saveDigest(f: FormData) {
  const to = String(f.get("to") ?? "").trim();
  if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return;
  await run("INSERT INTO settings (key,value) VALUES ('digest_to',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [to]);
  revalidatePath("/updates");
}
