import { query } from "@/lib/db";
import { listSalesManagers } from "@/lib/data";
import { getRollOptions } from "@/lib/rollOptions";
import { createManualEnquiry } from "@/lib/manualEnquiry";
import { PageHead } from "@/components/ui";
import ManualEnquiry from "@/components/ManualEnquiry";

export const dynamic = "force-dynamic";
const SOURCES = ["Email", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Exhibition", "Visit / walk-in", "Reference", "Website", "IndiaMART", "Other"];

import ChatLaunch from "@/components/ChatLaunch";

export default async function NewEnquiry({ searchParams }: { searchParams: Promise<{ err?: string; company?: string; party?: string }> }) {
  const { err, company, party } = await searchParams;
  // from "Start a new job": a company in the app comes by its number, a new one by its name
  const presetCompany = company && /^\d+$/.test(company) ? (await query<{ name: string }>("SELECT name FROM clients WHERE id=$1", [parseInt(company, 10)]))[0]?.name : (party ?? company)?.trim().slice(0, 120);
  const [managers, options, clients] = await Promise.all([
    listSalesManagers(), getRollOptions(),
    query<{ name: string }>("SELECT name FROM clients WHERE NOT hidden AND NOT not_a_company UNION SELECT a.alias FROM client_aliases a JOIN clients c ON c.id=a.client_id WHERE NOT c.hidden AND NOT c.not_a_company ORDER BY 1"),
  ]);
  return (
    <>
      <ChatLaunch label="Record with chat" prompt="I want to record a new enquiry. I will tell you the client and what they want (or attach the message or drawing). Ask me only what is missing: sales manager, source and date." />
      <PageHead title="New enquiry" sub="Paste what the client sent and attach the drawings, then press Read it. The form fills itself in, and the AI can read each drawing. Nothing is saved until you press Save enquiry." />
      <ManualEnquiry managers={managers.map((u) => ({ id: u.id, name: u.name }))} options={options} clientNames={clients.map((c) => c.name)} sources={SOURCES}
        action={createManualEnquiry} today={new Date().toISOString().slice(0, 10)} err={err} presetCompany={presetCompany || undefined} />
    </>
  );
}
