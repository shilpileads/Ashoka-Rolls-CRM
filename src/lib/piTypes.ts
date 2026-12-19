// What passes between the PI upload screen and the server: every field printed on a PI.
import type { ChallanPerson } from "./challanTypes";

export interface PiLine { description: string; qty: number; rate: number; amount: number; roller: string; coating: string; dia: number | null; fl: number | null; work: "grinding" | "recoating" | "repair" | "new" | ""; per?: string; hsn?: string }
/** A person named on a PI (the same shape as on a challan). */
export type PiPerson = ChallanPerson;

export interface PiFields {
  path: string; name: string;
  piNo: string; date: string; reference: string; poRef: string; poDate: string; work: "job_work" | "new_roll"; kinds: string; unit: "Ghaziabad" | "Ahmedabad" | "";
  company: string; gstNo: string; address: string; city: string; state: string; attn: string;
  currency: string; basic: number | null; taxType: "IGST" | "CGST+SGST" | ""; interstate: boolean; gstPct: number; gstAmount: number | null; otherCharges: number | null; grand: number | null;
  advancePct: number | null; advanceDue: number | null; received: number | null; receivedOn: string; mode: string; paymentTerms: string; deliveryTerms: string; remarks: string;
  bankName: string; bankAccount: string; bankIfsc: string; bankBranch: string;
  extra: { label: string; value: string }[]; lines: PiLine[]; people: PiPerson[];
}

/** A PI already in the app that carries the same number (one row per company). */
export interface SameNo { id: number; company: string; clientId: number; enquiryId: number; revision: number; date: string; amount: number | null }

export interface PiGuess extends PiFields {
  textLen: number; clash: { company: string; quoteNo: string } | null; sameNo: SameNo[]; warnings: string[]; readBy: "ai" | "rules";
}

/** An enquiry the PI could belong to. */
export interface PiOption { enquiryId: number; company: string; label: string; date: string; why: string; otherCompany: boolean; quoteId: number | null }
export interface PiLinkOptions { options: PiOption[]; suggested: number | null }

/** The papers of the enquiry the PI is being saved against. */
export interface PiLink {
  enquiryId: number; clientId: number; company: string; label: string;
  quotes: { id: number; label: string }[]; pos: { id: number; no: string; label: string }[];
  linked: import("./linkedTypes").Linked; prefill: { company: string; address: string; city: string; state: string; gstNo: string };
}

export interface PiSaveArgs extends PiFields {
  managerId: number | null; source: string; userId: number | null; allowDuplicate?: boolean; enquiryId?: number | null; quoteId?: number | null; poId?: number | null;
}

/** "M/s. Shree Shyam Traders Pvt Ltd" and "SHREE SHYAM TRADERS" are the same name. */
export const companyKey = (s: string) => s.toLowerCase().replace(/^\s*m\/s\.?/, "").replace(/\b(pvt|private|ltd|limited|llp|the)\b/g, " ").replace(/[^a-z0-9]+/g, "").trim();

export interface OrderRow { description: string; qty: number; rate: number }
/** What one order holds: shown under "This PI is for". */
export interface OrderDetail {
  po: { id: number; no: string; date: string; value: number | null; terms: string; delivery: string; file: boolean; lines: OrderRow[] } | null;
  quote: { no: string; date: string; sent: boolean; subtotal: number; total: number; payment: string; delivery: string; lines: OrderRow[] } | null;
  challan: { no: string; date: string } | null;
  enquiry: { date: string; work: string; manager: string; source: string; subject: string; rollers: string[]; rows: (OrderRow & { dia: number | null; fl: number | null })[] };
  pi: string[];
  /** the latest PI with its rows */
  piDoc?: { no: string; date: string; total: number; terms: string; lines: OrderRow[] } | null;
  /** every paper of the order that can be opened */
  docs: { group: "po" | "quote" | "pi" | "challan" | "drawing" | "enquiry" | "other"; label: string; href: string; type: "pdf" | "image" | "link" }[];
  message: string;
  journey: import("./journey2").JStep[];
}
