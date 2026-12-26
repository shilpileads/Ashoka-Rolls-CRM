import { query } from "@/lib/db";
import { getBrief } from "@/lib/enquiryBrief";
import { docHref } from "@/lib/files";
import { drawingKey, hiddenDrawingKeys, NOT_A_DRAWING_FILE } from "@/lib/hiddenDrawings";


/** What the client asked for, in a few plain bullets, with the client's drawings to open: sits under the costing sheet so the MD reads the enquiry and the costing together.
 *  No client contact names or numbers. */
export default async function ClientEnquiryBrief({ enquiryId }: { enquiryId: number }) {
  const hid = await hiddenDrawingKeys(enquiryId).catch(() => new Set<string>());
  const dr = await query<{ name: string | null; url: string }>(
    `SELECT name, url FROM (SELECT d.name, d.url, CASE WHEN d.kind='drawing' THEN 0 ELSE 1 END AS pri, d.id AS o FROM documents d WHERE d.enquiry_id=$1 AND d.kind IN ('drawing','enquiry','other') AND d.name ~* '\\.(pdf|png|jpe?g|tiff?|webp)$' AND d.name !~* '(logo|signature|ARLLP|banner|facebook|linkedin|twitter|instagram)'
     UNION ALL SELECT a.filename, a.saved_path, 1, 0 FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.enquiry_id=$1 AND a.saved_path IS NOT NULL AND a.filename ~* '\\.(pdf|png|jpe?g|tiff?|webp)$' AND COALESCE(a.size,100000) >= 20000 AND ${NOT_A_DRAWING_FILE}) x ORDER BY pri, o DESC LIMIT 12`, [enquiryId]).catch(() => []);
  const seen = new Set<string>();
  const files: { name: string; href: string }[] = [];
  for (const d of dr) { const h = docHref(d.url), k = drawingKey(d.url); if (h && !seen.has(k) && !hid.has(k)) { seen.add(k); files.push({ name: (d.name ?? "Drawing").replace(/\.[a-z0-9]+$/i, ""), href: h }); } }
  const bullets = await getBrief(enquiryId);
  if (!bullets.length && !files.length) return null;
  return (
    <section className="mt-10 rounded-xl border border-stone-200 bg-white px-6 py-6">
      <h2 className="text-[15px] font-bold uppercase tracking-wide text-stone-900">Client enquiry</h2>
      {bullets.length ? (
        <ul className="mt-4 space-y-2.5 text-[14px] leading-snug text-stone-900">
          {bullets.map((t, k) => <li key={k}>• {t}</li>)}
        </ul>
      ) : null}
      {files.length ? (
        <div className="mt-6 border-t border-stone-200 pt-4">
          <div className="text-[12px] font-bold uppercase tracking-wide text-stone-600">Client drawings (tap to open)</div>
          <ul className="mt-3 space-y-2.5 text-[14px]">
            {files.map((f, k) => <li key={k}>{k + 1}. <a href={f.href} target="_blank" rel="noreferrer" className="font-semibold text-sky-800 underline">{f.name}</a></li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
