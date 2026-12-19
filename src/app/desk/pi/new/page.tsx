import { listUsers } from "@/lib/data";
import { one } from "@/lib/db";
import { piLink } from "@/lib/piLink";
import PiStart from "@/components/desk/PiStart";
import PiMake from "@/components/desk/PiMake";
import { Crumbs } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

/** Upload a PI made outside (?mode=upload, or from an enquiry), or start one here (?mode=make). */
export default async function NewPiFirst({ searchParams }: { searchParams: Promise<{ mode?: string; enquiry?: string; company?: string }> }) {
  const sp = await searchParams;
  const users = await listUsers();
  const managers = users.filter((u) => ["sales", "admin"].includes(String(u.role))).map((u) => ({ id: u.id, name: u.name }));
  const enq = sp.enquiry && /^\d+$/.test(sp.enquiry) ? parseInt(sp.enquiry, 10) : null;
  const make = sp.mode === "make" && !enq;
  const link = enq ? await piLink(enq) : null;
  // from "Start a new job": a company in the app comes by its number, a new one by its name
  const company = sp.company && /^\d+$/.test(sp.company) ? (await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [parseInt(sp.company, 10)]))?.name : sp.company?.trim().slice(0, 120);
  const title = make ? "Make a PI" : "Upload PI";
  return (
    <>
      <Crumbs items={[{ label: "Home", href: "/desk" }, { label: "PI", href: "/desk/pi" }, { label: title }]} />
      <div className="mx-auto mb-4 max-w-5xl"><h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1></div>
      {make ? <PiMake managers={managers} company={company || undefined} /> : <PiStart managers={managers} start={link} />}
    </>
  );
}
