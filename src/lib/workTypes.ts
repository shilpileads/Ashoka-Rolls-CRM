/** The seven kinds of job work, as picked everywhere a roller's "type of work" is chosen. */
export const JOB_WORKS = ["Re-coating", "Grinding", "Repair", "Re-coating + Grinding", "Re-coating + Repair", "Grinding + Repair", "Re-coating + Grinding + Repair"];
/** The kinds of job work across several rollers, said once: "Re-coating + Grinding". */
export const jobKinds = (works: string[]) => ["Re-coating", "Grinding", "Repair"].filter((k) => works.some((w) => String(w ?? "").split(" + ").includes(k))).join(" + ");
