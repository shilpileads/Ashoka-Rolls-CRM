"use client";
import { btnCls } from "@/components/ui";

export default function PrintButton({ label = "Print / Save as PDF" }: { label?: string }) {
  return (
    <button type="button" className={btnCls} onClick={() => window.print()}>
      {label}
    </button>
  );
}
