import type { ReactNode } from "react";
import { query } from "@/lib/db";
import type { DF } from "@/lib/desk";
import { Crumbs } from "./ui";

/** The top of every folder page: where you are, what it is called, and the buttons that start something new. */
export async function FolderHead({ f, folder, sub, actions }: { f: DF; folder: string; sub?: string; actions?: ReactNode }) {
  let co: { name: string } | null = null;
  if (f.company != null) co = (await query<{ name: string }>("SELECT name FROM clients WHERE id=$1", [f.company]))[0] ?? null;
  const items = co
    ? [{ label: "Home", href: "/desk" }, { label: "Companies", href: "/desk/companies" }, { label: co.name, href: `/desk/companies/${f.company}` }, { label: folder }]
    : [{ label: "Home", href: "/desk" }, { label: folder }];
  return (
    <>
      <Crumbs items={items} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{co ? `${co.name}: ${folder}` : folder}</h1>
          {sub ? <p className="mt-0.5 text-sm text-stone-600">{sub}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    </>
  );
}

/** The "Show more" link: the same page with a longer list, keeping every filter. */
export function moreHref(path: string, sp: Record<string, string | string[] | undefined>, n: number) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const x = Array.isArray(v) ? v[0] : v; if (x && k !== "n") p.set(k, x); }
  p.set("n", String(n));
  return `${path}?${p.toString()}`;
}
