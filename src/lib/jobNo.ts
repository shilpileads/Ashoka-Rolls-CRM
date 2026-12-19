import { one } from "./db";

/** The next job card number of the financial year the rollers came in: ARL/26-27/2774. */
export async function nextJobNo(received: string): Promise<string> {
  const y = parseInt(received.slice(0, 4), 10), m = parseInt(received.slice(5, 7), 10); const fy = m >= 4 ? y : y - 1; const tag = `ARL/${String(fy).slice(2)}-${String(fy + 1).slice(2)}/`;
  const mx = await one<{ n: number | null }>("SELECT max((regexp_replace(job_no, '^.*/', ''))::int) AS n FROM jobcards WHERE job_no LIKE $1 AND regexp_replace(job_no, '^.*/', '') ~ '^[0-9]+$'", [`${tag}%`]);
  return `${tag}${Math.max(mx?.n ?? 0, 2773) + 1}`;
}
