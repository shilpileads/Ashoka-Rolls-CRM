/** Whether a quotation was made from the costing sheet or made direct. Null when never recorded (older ones, and ones made outside the app). */
export type MadeFrom = "costing" | "direct";

export const madeFromText = (v?: string | null): string | null => (v === "costing" ? "Made from costing sheet" : v === "direct" ? "Made direct (no costing sheet)" : null);
