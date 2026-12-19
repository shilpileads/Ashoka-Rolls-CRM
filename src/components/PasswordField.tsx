"use client";
import { useState } from "react";

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A temporary-password box with a "Generate" button, so the password is seen (and can be written down) before it is saved. */
export default function PasswordField({ className }: { className?: string }) {
  const [v, setV] = useState("");
  const gen = () => { const a = new Uint32Array(10); crypto.getRandomValues(a); setV(Array.from(a, (x) => ALPHABET[x % ALPHABET.length]).join("")); };
  return (
    <span className="inline-flex items-center gap-1.5">
      <input name="password" value={v} onChange={(e) => setV(e.target.value)} required minLength={8} placeholder="Temporary password" autoComplete="off" className={className} />
      <button type="button" onClick={gen} className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[12.5px] font-semibold hover:border-red-400">Generate</button>
    </span>
  );
}
