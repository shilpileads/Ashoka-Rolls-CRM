"use client";
/** A form that asks "are you sure?" before it is sent. */
export default function ConfirmForm({ action, confirmText, children, className }: { action: (f: FormData) => void | Promise<void>; confirmText: string; children: React.ReactNode; className?: string }) {
  return <form action={action} className={className} onSubmit={(e) => { if (!window.confirm(confirmText)) e.preventDefault(); }}>{children}</form>;
}
