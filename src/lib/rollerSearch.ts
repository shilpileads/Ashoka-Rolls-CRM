// Finding a roller: every place a roller is written is searched (the enquiry, the challan it came on, the quotation, the PI, the PO and the mail subject),
// and every word typed must be on the same line ("size press bottom" finds SIZE PRESS BOTTOM ROLL). A size such as 630x2900 is one word.

const LINES = `
  SELECT enquiry_id AS eid, concat_ws(' ', roll_type, coating, machine, section, position, drawing_no, repair_work, round(dia)::text || 'x' || round(fl)::text) AS t FROM enquiry_rolls
  UNION ALL SELECT j.enquiry_id, concat_ws(' ', x.roll_name, x.job_work, x.rubber_type, round(x.initial_dia)::text || 'x' || round(x.face_len)::text) FROM jobcard_rollers x JOIN jobcards j ON j.id=x.jobcard_id
  UNION ALL SELECT q.enquiry_id, l.description FROM quote_lines l JOIN quotes q ON q.id=l.quote_id WHERE NOT q.is_test
  UNION ALL SELECT p.enquiry_id, l.description FROM pi_lines l JOIN proforma_invoices p ON p.id=l.pi_id
  UNION ALL SELECT o.enquiry_id, concat_ws(' ', l.roller, l.work, l.description, round(l.dia)::text || 'x' || round(l.fl)::text) FROM po_lines l JOIN purchase_orders o ON o.id=l.po_id
  UNION ALL SELECT id, subject FROM enquiries`;

/** The words to look for; "roll" and "roller" say nothing, so they are left out. */
export function rollerWords(text: string): string[] {
  const words = text.toLowerCase().replace(/\s*[×*]\s*|(?<=\d)\s*x\s*(?=\d)/g, "x").split(/[\s,]+/).map((w) => w.replace(/[%_\\]/g, "")).filter(Boolean);
  const kept = words.filter((w) => !/^(rolls?|rollers?)$/.test(w));
  return (kept.length ? kept : words).slice(0, 8);
}

/** A condition on an enquiry id column: that enquiry has a roller line with all the words. `add` binds a value and returns its placeholder. Null when nothing was typed. */
export function rollerCondition(text: string, idColumn: string, add: (v: unknown) => string): string | null {
  const words = rollerWords(text);
  if (!words.length) return null;
  // our own quotation wording ("Complete to Size : ...") is not part of the roller's name: it would make every "press" roll look like a "size press" one
  const line = "regexp_replace(regexp_replace(lower(x.t), 'complete to size|size *:', ' ', 'g'), '([0-9])\\s*[x×*]\\s*([0-9])', '\\1x\\2', 'g')";
  const all = words.map((w) => (w === "bdr" ? `(${line} LIKE ${add("%bdr%")} OR ${line} LIKE ${add("%blind%drill%")})` : `${line} LIKE ${add(`%${w}%`)}`));
  return `${idColumn} IN (SELECT x.eid FROM (${LINES}) x WHERE x.eid IS NOT NULL AND ${all.join(" AND ")})`;
}
