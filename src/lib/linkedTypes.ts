/** The papers of one enquiry, as shown in a "linked" row. */
export interface Linked {
  enquiryId: number;
  quote: { id: number; no: string } | null;
  pi: { id: number; no: string } | null;
  pos: { id: number; no: string; file: string | null }[];
  challans: { id: number; clientId: number; no: string; file: string | null }[];
}
