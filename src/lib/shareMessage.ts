// The WhatsApp message to the MD with a costing link.
import { JOB_OPTIONS } from "./costDash/types";

export interface CostLine { roller: string | null; dia: number | null; fl: number | null; total: number; status: string; kind: string | null; option: number | null; jobTypes: string | null }

/** "New roller", or "Job work: Re-coating + Grinding" (one of the seven kinds picked on the costing sheet). */
export function workOfLine(l: Pick<CostLine, "kind" | "option" | "jobTypes">): string {
  if (l.kind === "new_roll") return "New roller";
  const picked = l.option != null ? JOB_OPTIONS[l.option]?.[0] : undefined;
  const type = picked ?? (l.jobTypes ?? "").trim();
  return type ? `Job work: ${type}` : "Job work (type not chosen on the sheet)";
}

export function costingMessage(company: string, lines: CostLine[], url: string, brief: string[] = []): string {
  const rs = (v: number) => "Rs " + Math.round(v).toLocaleString("en-IN");
  return [`*Costing sheet for approval*`, company,
    ...lines.flatMap((l) => ["",
      `• ${[l.roller ?? "Roller", l.dia && l.fl ? `${Math.round(l.dia)} x ${Math.round(l.fl)}` : ""].filter(Boolean).join(" ")}`,
      `*${workOfLine(l)}*`,
      `${rs(l.total)} (one roller)${l.status === "approved" ? " - approved" : ""}`]),
    ...(brief.length ? ["", "*Client enquiry*", ...brief.map((b) => `• ${b}`), "(client drawings are on the link, below the costing)"] : []),
    "", "Tap to see it and press Approve:", url].join("\n");
}
