"use client";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import ChatApp from "@/components/ChatApp";

/** Every page gets a "do it with chat" button with a first message that fits the page. Pages with their own button (quotation desk, new enquiry) are left out. */
const LAUNCH: { rx: RegExp; label: string; prompt: (p: string) => string }[] = [
  { rx: /^\/enquiries\/(\d+)$/, label: "Do this with chat", prompt: (p) => `I'm on enquiry ${p.split("/")[2]}. Tell me where it stands in one line, then ask what I want to do (make or revise the quotation, mark it sent, record the PO or a payment, change the sales manager or status).` },
  { rx: /^\/pi\/new/, label: "Make PI with chat", prompt: () => "I want to make a proforma invoice. Ask me which enquiry or quotation, and what is missing." },
  { rx: /^\/invoices\/new/, label: "Make invoice with chat", prompt: () => "I want to make a tax invoice. Ask me which enquiry and what is missing." },
  { rx: /^\/jobwork\/dispatch/, label: "Dispatch with chat", prompt: () => "I want to dispatch rollers. Ask me which job and which rollers." },
  { rx: /^\/jobwork\/new/, label: "Receive with chat", prompt: () => "A challan came in for job work. Ask me the company and the rollers." },
  { rx: /^\/jobwork/, label: "Ask about job work", prompt: () => "I'm on the job work page. Ask what I want to know or do: what is in the plant, what is ready, what is waiting." },
  { rx: /^\/clients\/(\d+)$/, label: "Do this with chat", prompt: (p) => `I'm on company ${p.split("/")[2]}. Ask what I want to do: add a contact or address, or record an enquiry.` },
  { rx: /^\/(clients|mail|inbox|settings|tools|rates|approvals|quotes)(\/|$)/, label: "Do it with chat", prompt: () => "I'm on this page. Ask what I want to do or know about it." },
  { rx: /^\/$/, label: "Do it with chat", prompt: () => "Ask me what I want to do: record an enquiry, attach a quotation, mark one sent, record a PO or a payment, or find something." },
  { rx: /^\/(?!ask)/, label: "Do it with chat", prompt: () => "I'm on this page. Ask what I want to do or know about it." }, // every other page gets the same button
];

/** The "Ask Claude" button on every page: opens the chat in a side panel, aware of the page you are on. */
export default function AskClaude() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const sp = useSearchParams();
  const q = sp.toString();
  void q;
  // forms (quotation, enquiry, mail drafts) keep the corner free: the sidebar link opens the same panel there
  const formPage = /^\/quotedesk|\/quote$|\/new$|\/dispatch$|^\/quotes\/ai|^\/mail\/draft|^\/pick/.test(path);
  const [seed, setSeed] = useState("");
  useEffect(() => { const f = (e: Event) => { setSeed(String((e as CustomEvent).detail?.prompt ?? "")); setOpen(true); }; window.addEventListener("open-ask-claude", f); return () => window.removeEventListener("open-ask-claude", f); }, []);
  const launch = /^\/enquiries\/\d+\/quote\/?$/.test(path) ? undefined : LAUNCH.find((l) => l.rx.test(path));   // the quotation form has its own "Edit this quotation with AI"
  if (path === "/ask") return null;
  return (
    <div className="no-print">
      {!open && !formPage && !launch && (
        <button type="button" onClick={() => setOpen(true)} className="fixed bottom-4 right-4 z-40 rounded-full bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-stone-700">✦ Ask Claude</button>
      )}
      {!open && launch && (
        <button type="button" onClick={() => { setSeed(launch.prompt(path)); setOpen(true); }} className="fixed bottom-4 right-4 z-40 md:bottom-auto md:top-3 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-red-700">✦ {launch.label}</button>
      )}
      {open && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-stone-300 bg-white shadow-2xl">
          <div className="flex items-center border-b border-stone-200 px-3 py-2">
            <span className="text-sm font-bold">✦ Ask Claude</span>
            <span className="ml-2 text-[11px] text-stone-500">asks first, then does it when you press Do it</span>
            <a href="/ask" className="ml-auto text-[11px] text-sky-700 underline">Open full chat</a>
            <button type="button" onClick={() => setOpen(false)} className="ml-2 rounded px-2 text-lg leading-none text-stone-500 hover:bg-stone-100">×</button>
          </div>
          <div className="min-h-0 flex-1"><ChatApp compact seed={seed} /></div>
        </div>
      )}
    </div>
  );
}

/** The same chat, opened from the sidebar or the top bar. */
export function AskClaudeLink({ pill = false }: { pill?: boolean }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event("open-ask-claude"))}
      className={pill ? "shrink-0 rounded-full bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm" : "mx-1.5 mb-2 flex items-center rounded-md bg-stone-900 px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-white hover:bg-stone-700"}>✦ Ask Claude</button>
  );
}
