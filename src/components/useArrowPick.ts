"use client";
import { useEffect, useRef, useState } from "react";

/** A search box with matches under it: Down / Up move through them, Enter picks the marked one. Mark that one with data-pick="on". */
export function useArrowPick(count: number, onPick: (i: number) => void, key: string, start = 0) {
  const [sel, setSel] = useState(start);
  const list = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => setSel(start), [key, count, start]);
  useEffect(() => {
    if (!moved.current) return; // pointing with the mouse must not scroll the list
    moved.current = false;
    (list.current ?? document).querySelector('[data-pick="on"]')?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); moved.current = true;
      setSel((s) => Math.max(0, Math.min(count - 1, s + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      e.preventDefault(); // never submits the form behind the box
      if (sel >= 0 && sel < count) onPick(sel);
    }
  };
  return { sel, setSel, list, onKeyDown };
}
