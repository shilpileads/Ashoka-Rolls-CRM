/** A quotation line read from a PDF arrives as one long run of words. This puts it back in points, one per line, like the quotation itself. */
const LABELS = [
  "Complete to Size\\s*:", "Bearing No\\.?\\s*:", "Bearing Cent(?:er|re)\\s*:", "Shell Thickness\\s*:", "Coating Thickness\\s*:", "Face Length\\s*:",
  "Manufacturing\\s*&\\s*Design Concept\\s*:", "Manufactured with", "Fitted with", "Dynamic(?:ally)? Balance",
];

export function tidyDescription(raw: string | null | undefined): string {
  const src = (raw ?? "").trim();
  if (!src) return "";
  // already in points (made in the app, or tidied before)
  if (src.includes("\n") && !/^[.\s]*\d+\.\s/.test(src)) return src;
  let t = src.replace(/^[.\s]*\d+\.\s*/, "").replace(/\s+/g, " ").trim();
  // the quantity and price sit in their own columns on the quotation; they are not part of the wording
  t = t.replace(/\s\d{1,3}\s+[\d,]{4,}\s*\/-\s*(?:Each|Nos?\.?)?/gi, " ");
  for (const l of LABELS) t = t.replace(new RegExp("\\s+(" + l + ")", "gi"), "\n$1");
  return t.split("\n").map((x) => x.trim()).filter(Boolean).join("\n");
}
