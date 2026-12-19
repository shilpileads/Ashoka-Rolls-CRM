// Dates typed into a folder's search box ("7 dec", "december 2026", "last week", "28-11-2026") become a date range; the rest of what was typed stays a search.
// Pure and dependency free, so the search box (to show what was understood) and the server (to filter) read it the same way.
export interface DateWords { rest: string; from: string; to: string; label: string }

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const mIndex = (w: string) => MONTHS.indexOf(w.slice(0, 3));
const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${p2(m + 1)}-${p2(d)}`;
const isoOf = (d: Date) => iso(d.getFullYear(), d.getMonth(), d.getDate());
const shortDay = (s: string) => { const [y, m, d] = s.split("-").map(Number); return `${d} ${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`; };
const monthName = (m: number, y: number) => `${MONTHS[m][0].toUpperCase()}${MONTHS[m].slice(1)} ${y}`;
const validDay = (y: number, m: number, d: number) => { const t = new Date(y, m, d); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d; };
const fullYear = (s: string) => (s.length === 2 ? 2000 + parseInt(s, 10) : parseInt(s, 10));

/** No year typed: the latest such date that is not in the future. */
function yearFor(today: Date, m: number, d: number): number {
  const y = today.getFullYear();
  return new Date(y, m, d) > today ? y - 1 : y;
}

export function parseDateWords(input: string, now: Date = new Date()): DateWords | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const q = " " + input.toLowerCase().replace(/\s+/g, " ").trim() + " ";
  const done = (re: RegExp, from: string, to: string, label: string): DateWords => ({ rest: q.replace(re, " ").replace(/\s+/g, " ").trim(), from, to, label });
  let m: RegExpExecArray | null;

  // 28-11-2026, 28/11/26, 28.11.2026 (day first, as written on Indian papers)
  if ((m = /\s(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?=\s)/.exec(q))) {
    const y = fullYear(m[3]), mo = parseInt(m[2], 10) - 1, d = parseInt(m[1], 10);
    if (validDay(y, mo, d)) { const s = iso(y, mo, d); return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), s, s, shortDay(s)); }
  }
  // 2026-11-28
  if ((m = /\s(\d{4})-(\d{2})-(\d{2})(?=\s)/.exec(q))) {
    const y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (validDay(y, mo, d)) { const s = iso(y, mo, d); return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), s, s, shortDay(s)); }
  }
  // 7 dec, 7th december 2026
  if ((m = new RegExp(`\\s(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}(?:\\s+(\\d{4}))?(?=\\s)`).exec(q))) {
    const d = parseInt(m[1], 10), mo = mIndex(m[2]), y = m[3] ? +m[3] : yearFor(today, mo, d);
    if (validDay(y, mo, d)) { const s = iso(y, mo, d); return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), s, s, shortDay(s)); }
  }
  // dec 7, december 7th 2026
  if ((m = new RegExp(`\\s${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(\\d{4}))?(?=\\s)`).exec(q))) {
    const d = parseInt(m[2], 10), mo = mIndex(m[1]), y = m[3] ? +m[3] : yearFor(today, mo, d);
    if (validDay(y, mo, d)) { const s = iso(y, mo, d); return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), s, s, shortDay(s)); }
  }
  // december 2026, dec 2026
  if ((m = new RegExp(`\\s${MONTH_RE}\\s+(\\d{4})(?=\\s)`).exec(q))) {
    const mo = mIndex(m[1]), y = +m[2];
    return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), iso(y, mo, 1), iso(y, mo, new Date(y, mo + 1, 0).getDate()), monthName(mo, y));
  }
  // december, dec
  if ((m = new RegExp(`\\s${MONTH_RE}(?=\\s)`).exec(q))) {
    const mo = mIndex(m[1]), y = new Date(today.getFullYear(), mo, 1) > today ? today.getFullYear() - 1 : today.getFullYear();
    // "may" is also an ordinary word: on its own it is the month, beside other words it is left as a word to search
    if (m[1] === "may" && q.trim() !== "may") return null;
    return done(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), iso(y, mo, 1), iso(y, mo, new Date(y, mo + 1, 0).getDate()), monthName(mo, y));
  }
  // today, yesterday, this / last week, this / last month, last N days
  if (/\stoday(?=\s)/.test(q)) return done(/\stoday(?=\s)/, isoOf(today), isoOf(today), "Today");
  if (/\syesterday(?=\s)/.test(q)) { const y = new Date(today); y.setDate(y.getDate() - 1); return done(/\syesterday(?=\s)/, isoOf(y), isoOf(y), "Yesterday"); }
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  if (/\sthis week(?=\s)/.test(q)) { const e = new Date(monday); e.setDate(e.getDate() + 6); return done(/\sthis week(?=\s)/, isoOf(monday), isoOf(e), "This week"); }
  if (/\slast week(?=\s)/.test(q)) { const s = new Date(monday); s.setDate(s.getDate() - 7); const e = new Date(monday); e.setDate(e.getDate() - 1); return done(/\slast week(?=\s)/, isoOf(s), isoOf(e), `Last week (${shortDay(isoOf(s))} to ${shortDay(isoOf(e))})`); }
  if (/\sthis month(?=\s)/.test(q)) return done(/\sthis month(?=\s)/, iso(today.getFullYear(), today.getMonth(), 1), iso(today.getFullYear(), today.getMonth(), new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()), monthName(today.getMonth(), today.getFullYear()));
  if (/\slast month(?=\s)/.test(q)) { const f = new Date(today.getFullYear(), today.getMonth() - 1, 1); return done(/\slast month(?=\s)/, isoOf(f), isoOf(new Date(f.getFullYear(), f.getMonth() + 1, 0)), monthName(f.getMonth(), f.getFullYear())); }
  if ((m = /\s(?:last|past)\s+(\d{1,3})\s+days?(?=\s)/.exec(q))) {
    const n = Math.min(parseInt(m[1], 10), 366), s = new Date(today); s.setDate(s.getDate() - n);
    return done(/\s(?:last|past)\s+\d{1,3}\s+days?(?=\s)/, isoOf(s), isoOf(today), `Last ${n} days`);
  }
  return null;
}
