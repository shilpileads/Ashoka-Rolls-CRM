import fs from "node:fs";
import path from "node:path";
import ChatLaunch from "@/components/ChatLaunch";

export const dynamic = "force-dynamic";

/** The quotation desk: enquiry, costing and the quotation sheet on one page. `?enquiry=ID` opens an enquiry that is already in the app (from a mail, the tracker or the desk itself). */
export default async function QuoteDeskPage({ searchParams }: { searchParams: Promise<{ enquiry?: string }> }) {
  const { enquiry } = await searchParams;
  const id = parseInt(enquiry ?? "", 10);
  // the page's version goes in the address, so an updated desk is never shown from an old copy kept by the browser
  let v = "0";
  try { v = String(Math.round(fs.statSync(path.resolve(process.cwd(), "public", "quotedesk.html")).mtimeMs)); } catch { /* no version */ }
  const src = `/quotedesk.html?v=${v}${Number.isFinite(id) ? `&enquiry=${id}` : ""}`;
  const seed = Number.isFinite(id) ? `Make a quotation for enquiry ${id}. Look at its rollers and past quotations to this client, tell me the price you suggest for each roller and why, and ask me anything you need.` : "I want to make a quotation. Ask me for the client and the rollers (or I will attach the drawing).";
  return <><ChatLaunch label="Make with chat" prompt={seed} /><iframe key={src} src={src} title="Quotation" style={{ width: "100%", height: "calc(100vh - 8px)", border: 0, display: "block" }} /></>;
}
