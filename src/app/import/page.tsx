import fs from "node:fs/promises";
import path from "node:path";
import { importMaster } from "@/lib/importMaster";
import { Card, PageHead, btnCls, inputCls } from "@/components/ui";
import { redirect } from "next/navigation";

const DATA_DIR = path.resolve(process.cwd(), "..", "data");

async function run(f: FormData) {
  "use server";
  const file = f.get("file");
  let buf: Buffer;
  if (file instanceof File && file.size > 0) buf = Buffer.from(await file.arrayBuffer());
  else buf = await fs.readFile(path.join(DATA_DIR, "master.xlsx"));
  const r = await importMaster(buf);
  redirect(`/import?done=${encodeURIComponent(JSON.stringify(r))}`);
}

export default async function ImportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const done = sp.done ? (JSON.parse(sp.done) as Record<string, number>) : null;
  let present = false;
  try { await fs.access(path.join(DATA_DIR, "master.xlsx")); present = true; } catch { /* none */ }
  return (
    <>
      <PageHead title="Import master sheet" sub="Load the historical Enquiry Journey data. Safe to re-run: earlier imported rows are replaced, entries made in the app are kept." />
      {done && (
        <Card title="Import finished" className="mb-4">
          <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            {Object.entries(done).map(([k, v]) => <div key={k}><div className="text-xs uppercase text-stone-500">{k}</div><div className="text-lg font-semibold">{v}</div></div>)}
          </div>
        </Card>
      )}
      <Card className="mb-4"><p className="text-sm text-stone-600">Mailbox reading (Google Takeout files) and the review queue live on <a className="text-red-700 underline" href="/inbox">the mail page</a>.</p></Card>
      <Card>
        <form action={run} className="space-y-3">
          <p className="text-sm text-stone-600">
            {present ? <>Found <code>data/master.xlsx</code> — leave the file box empty to use it.</> : <>Download the sheet as .xlsx and either save it as <code>C:\AshokaRolls\data\master.xlsx</code> or upload it here.</>}
          </p>
          <input type="file" name="file" accept=".xlsx" className={inputCls + " max-w-md"} />
          <button className={btnCls}>Import now</button>
        </form>
      </Card>
    </>
  );
}
