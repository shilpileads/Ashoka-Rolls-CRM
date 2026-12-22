"use client";
import { btnCls } from "@/components/ui";

export default function PrintButton({ label = "Print / Save as PDF", href }: { label?: string; href: string }) {
  return (
    <a className={btnCls} href={href} target="_blank" rel="noreferrer">
      {label}
    </a>
  );
}
