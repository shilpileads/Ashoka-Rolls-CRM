import { NextResponse } from "next/server";
import { run } from "@/lib/db";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
const INDUSTRIES = ["Paper & Board", "Printing & Publishing", "Packaging", "Textiles", "Steel & Metals", "OEM / Machinery", "Plastics, Rubber & Chemicals", "Other"];

/** The answers given on the dashboard's "The app needs your decision" box. Industry here; the sales manager goes through /api/company-manager. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { kind?: string; client_id?: number; value?: string };
  if (b.kind === "industry" && Number.isInteger(b.client_id) && INDUSTRIES.includes(String(b.value))) {
    await run("UPDATE clients SET industry=$2, industry_src='manual' WHERE id=$1", [b.client_id, b.value]);
    clearCache();
    return NextResponse.json({ ok: true });
  }
  // the × on an alert: it stays gone
  if (b.kind === "dismiss" && typeof b.value === "string" && /^[a-z]+:\d+:\d+$/.test(b.value)) {
    await run("CREATE TABLE IF NOT EXISTS ask_dismissed (key text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())");
    await run("INSERT INTO ask_dismissed (key) VALUES ($1) ON CONFLICT DO NOTHING", [b.value]);
    clearCache();
    return NextResponse.json({ ok: true });
  }
  // Undo on a crossed-out alert: it comes back
  if (b.kind === "undismiss" && typeof b.value === "string" && /^[a-z]+:\d+:\d+$/.test(b.value)) {
    await run("DELETE FROM ask_dismissed WHERE key=$1", [b.value]);
    clearCache();
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "bad request" }, { status: 400 });
}
