export const STAGES = [
  { key: "enquiry", label: "Enquiry", color: "bg-slate-100 text-slate-700" },
  { key: "quoted", label: "Quoted", color: "bg-blue-100 text-blue-700" },
  { key: "revised", label: "Revised", color: "bg-indigo-100 text-indigo-700" },
  { key: "po", label: "PO received", color: "bg-emerald-100 text-emerald-700" },
  { key: "pi", label: "PI sent", color: "bg-teal-100 text-teal-700" },
  { key: "invoiced", label: "Invoiced", color: "bg-amber-100 text-amber-800" },
  { key: "paid", label: "Paid", color: "bg-green-100 text-green-800" },
  { key: "lost", label: "Lost / Regret", color: "bg-red-100 text-red-700" },
] as const;

export const stageMeta = (k: string) => STAGES.find((s) => s.key === k) ?? STAGES[0];
export const STAGE_ORDER = STAGES.map((s) => s.key as string);

export const JOBWORK_TYPES = [
  "Recoating",
  "Grinding",
  "Repair",
  "Recoating + Grinding",
  "Recoating + Repair",
  "Grinding + Repair",
  "Recoating + Grinding + Repair",
];
export const ENQUIRY_TYPES = [
  { key: "jobwork", label: "Jobwork" },
  { key: "new_roll", label: "New Rolls Manufacturing" },
];
const EXTRA: Record<string, string> = { mixed: "Mixed", spares: "Spares / Parts" };
export const typeLabel = (k: string) => ENQUIRY_TYPES.find((t) => t.key === k)?.label ?? EXTRA[k] ?? k;
