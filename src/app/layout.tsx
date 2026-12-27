import BackButton from "@/components/BackButton";
import type { Metadata } from "next";
import Link from "@/components/NoPrefetchLink";
import { Geist } from "next/font/google";
import "./globals.css";
import { actingUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/auth";
import { aiStatus } from "@/lib/aiStatus";
import { setActingUser } from "@/lib/actions";
import { waitingSplit } from "@/lib/mailSync";
import { pendingMatches, unseenUpdates } from "@/lib/updates";
import AskClaude from "@/components/AskClaude";
import NavProgress from "@/components/NavProgress";
import { Suspense } from "react";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Ashoka Rolls — Enquiries & Quotations",
  description: "ERP + CRM for Ashoka Rolls LLP",
};

export const dynamic = "force-dynamic";

const HOME = { href: "/desk", label: "Home" };
const DASH = { href: "/", label: "Dashboard" };
const JOBWORK = { href: "/jobwork", label: "Jobwork" };
const ACTIVITY = { href: "/?view=activity&period=all&tally=all&m=all", label: "Recent activity" };
const QUOTES = { href: "/quotes", label: "Quotations" };
const SHEETS = { href: "/sheets", label: "Costing sheets" };
const APPROVALS = { href: "/approvals", label: "Approvals" };
const MORE = [
  { href: "/match", label: "To confirm" },
  { href: "/ask", label: "Claude chat" },
  { href: "/tools", label: "Tools" },
  { href: "/desk/people", label: "People" },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { users, me, signedIn, preview } = await actingUser();
  const role = me?.role ?? "";
  const ai = me ? aiStatus() : null;   // never holds the page up: it shows what is known and checks again behind it
  const split = await waitingSplit();
  const waiting = split.fresh + split.replies;
  const updates = await unseenUpdates();
  const toConfirm = await pendingMatches();
  const sheetsPending = (await import("@/lib/db").then((m) => m.query<{ n: number }>("SELECT count(*)::int AS n FROM enquiry_costings ec JOIN enquiries e ON e.id=ec.enquiry_id WHERE ec.status<>'approved' AND e.duplicate_of IS NULL AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=ec.enquiry_id AND NOT x.is_test AND x.status<>'superseded')")).catch(() => [{ n: 0 }]))[0]?.n ?? 0;   // costing sheets waiting for the MD's approval
  const badge = (href: string) => (href === "/sheets" && sheetsPending > 0 ? <span className="ml-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">{sheetsPending}</span> : href === "/mail" && waiting > 0 ? <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">{waiting}</span> : href === "/match" && toConfirm > 0 ? <span className="ml-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">{toConfirm}</span> : href === "/updates" && updates > 0 ? <span className="ml-2 rounded-full bg-sky-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">{updates}</span> : null);
  // what each role sees on the left: everyone has Home and the Dashboard; the rest is for the admin and the MD
  const menu = role === "admin" ? [HOME, DASH, JOBWORK, ACTIVITY, SHEETS, QUOTES] : role === "md" ? [HOME, DASH, SHEETS, JOBWORK, APPROVALS] : [HOME, DASH];
  const more = role === "admin" ? MORE : [];
  if (!me) return (
    <html lang="en" className={`${geist.variable} h-full antialiased`}><body suppressHydrationWarning className="min-h-full bg-stone-50 text-stone-900">{children}</body></html>
  );
  return (
    <html lang="en" className={`${geist.variable} h-full antialiased`}>
      <body suppressHydrationWarning className="min-h-full bg-stone-50 text-stone-900">
        <Suspense fallback={null}><NavProgress /></Suspense>
        <div className="flex min-h-screen">
          <aside className="no-print hidden w-40 shrink-0 flex-col border-r border-stone-200 bg-white md:flex">
            <Link href="/" className="block p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.jpg" alt="Ashoka Rolls" className="h-auto w-full" />
            </Link>
            <nav className="flex flex-1 flex-col gap-0.5 px-1.5">
              {menu.map((n) => (
                <Link key={n.href} href={n.href} className="flex items-center rounded-md px-2.5 py-1.5 font-medium hover:bg-red-50 hover:text-red-700">{n.label}</Link>
              ))}
              {more.length ? (
                <details className="mt-1">
                  <summary className="cursor-pointer list-none rounded-md px-2.5 py-1.5 font-medium text-stone-700 hover:bg-stone-100">More</summary>
                  <div className="flex flex-col">
                    {more.filter((n) => n.href !== "/match" || toConfirm > 0).map((n) => (
                      <Link key={n.href} href={n.href} className="flex items-center rounded-md py-1 pl-5 pr-2 text-[12px] font-medium hover:bg-red-50 hover:text-red-700">{n.label}{badge(n.href)}</Link>
                    ))}
                  </div>
                </details>
              ) : null}
              {role === "admin" ? <a href="/view?as=team" className="mt-2 rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-[12.5px] font-semibold text-amber-950 hover:bg-amber-100">See the team&apos;s view</a> : null}
              {signedIn ? (
                <div className="mt-auto border-t border-stone-200 px-2.5 py-3 text-[12px] text-stone-600">
                  <div className="text-[13px] font-semibold text-stone-900">{me.name}</div>
                  <div>{ROLE_LABEL[role] ?? role}</div>
                  <Link href="/account/password" className="mt-1 block font-semibold text-stone-700 underline hover:text-red-700">Change password</Link>
                  <form action="/api/auth/logout" method="POST"><button className="mt-1 font-semibold text-red-700 underline">Sign out</button></form>
                </div>
              ) : null}
            </nav>
          </aside>
          <main className="min-w-0 flex-1 p-3 md:p-5">
            <nav className="no-print -mx-1 mb-4 flex gap-1 overflow-x-auto md:hidden">
              
              {[...menu, ...more].filter((n) => n.href !== "/match" || toConfirm > 0).map((n) => (
                <Link key={n.href} href={n.href} className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-medium shadow-sm">
                  {n.label}
                </Link>
              ))}
            </nav>
            {preview ? (
              <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-950">
                <span><b>Team view.</b> This is what Rahul and Aman see. Anything you save here is real.</span>
                <a href="/view?as=mine" className="rounded-md bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700">Back to my view</a>
              </div>
            ) : null}
            {ai?.out ? (
              <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-red-500 bg-red-50 px-4 py-2.5 text-[13.5px] text-red-900">
                <span>{ai.out === "credit" ? <><b>AI credit has run out.</b> Papers and messages cannot be read automatically: fill the boxes by hand{role === "admin" ? " until credit is bought." : ", and tell Shilpi."}</> : <><b>The AI key is not working.</b> Papers and messages cannot be read automatically: fill the boxes by hand{role === "admin" ? "." : ", and tell Shilpi."}</>}</span>
                <span className="flex gap-2">
                  {role === "admin" ? <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer" className="rounded-md bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700">Buy credit</a> : null}
                  <a href="/api/ai-status" className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-red-800 hover:border-red-500">Check again</a>
                </span>
              </div>
            ) : null}
            <div><BackButton /></div>
            {children}
          </main>
        </div>
        <script dangerouslySetInnerHTML={{ __html: "(function(){function menus(){return Array.prototype.filter.call(document.querySelectorAll('details[open]'),function(d){var p=d.children[1];return p&&getComputedStyle(p).position==='absolute'})}document.addEventListener('click',function(e){var t=e.target;menus().forEach(function(d){if(!d.contains(t))d.removeAttribute('open')})},true);document.addEventListener('keydown',function(e){if(e.key==='Escape')menus().forEach(function(d){d.removeAttribute('open')})})})();" }} />
        <script dangerouslySetInnerHTML={{ __html: "(function(){var RE=/\\b(?:MAIL\\/)?LEG-\\d+\\b/g;function clean(n){var w=document.createTreeWalker(n||document.body,NodeFilter.SHOW_TEXT,null),t,list=[];while((t=w.nextNode())){if(RE.test(t.nodeValue)){list.push(t)}RE.lastIndex=0}list.forEach(function(x){var p=x.parentNode;if(p&&/^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(p.nodeName))return;x.nodeValue=x.nodeValue.replace(/\\bMAIL\\/LEG-\\d+\\b/g,'no number').replace(/\\bLEG-\\d+\\b/g,'').replace(/\\s{2,}/g,' ')})}var tm=null;function later(){if(tm)clearTimeout(tm);tm=setTimeout(function(){clean()},150)}document.addEventListener('DOMContentLoaded',function(){clean();new MutationObserver(later).observe(document.body,{childList:true,subtree:true,characterData:true})});if(document.readyState!=='loading'){clean();new MutationObserver(later).observe(document.body,{childList:true,subtree:true,characterData:true})}})();" }} />
        {role === "entry" ? null : <Suspense fallback={null}><AskClaude /></Suspense>}
      </body>
    </html>
  );
}
