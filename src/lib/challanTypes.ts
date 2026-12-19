// What passes between the challan upload screen and the server.
import type { LineCompare, Side } from "./piMatch";

export interface ChallanLine { roller: string; work: string; qty: number; dia: number | null; finishDia: number | null; fl: number | null; camber: string; hardness: string; rubber: string; jobNo: string; remark: string; thickness: string; journalRepair: string }
/** A person named on the challan. add: save to the company's contacts. saved: already there under this name. */
export interface ChallanPerson { name: string; designation: string; email: string; phone: string; add: boolean; saved: string | null }
export interface ChallanFields {
  path: string; name: string; company: string; address: string; city: string; state: string; gstNo: string; challanNo: string; date: string; receivedOn: string;
  unit: "Ghaziabad" | "Ahmedabad"; poRef: string; remarks: string; lines: ChallanLine[]; people: ChallanPerson[];
  jobCardNo: string; vehicleNo: string; transporter: string; ewayNo: string; returnBy: string; value: number | null; extra: { label: string; value: string }[];
}
/** A challan of the same company and number that is already in the app. */
export interface ChallanDup { jobcardId: number; jobNo: string | null; company: string }
export interface ChallanGuess extends ChallanFields { warnings: string[]; readByAi: boolean; dup: ChallanDup | null }
export interface ChallanMatch {
  enquiryId: number; company: string; date: string; label: string; otherCompany: boolean; quotes: string[]; pis: { id: number; label: string }[]; pos: { id: number; label: string; href: string | null }[]; challans: string[];
  compare: LineCompare[]; good: boolean; why: string;
}
export interface ChallanMatchResult { lines: Side[]; matches: ChallanMatch[]; suggest: { enquiryId: number | null; text: string } }
export interface ChallanSave extends ChallanFields { enquiryId: number | null; managerId: number | null; source: string; userId: number | null; allowDuplicate?: boolean }
export interface ChallanSaved { attached?: boolean; enquiryId: number | null; clientId: number; jobcardId: number; jobNo: string | null; created: boolean; piId: number | null; contacts: { id: number; name: string; email: string; isNew: boolean }[]; poNo?: string | null }
