"use client";
/** A button that opens the chat side panel with a first message already typed, so any page can be done "with chat" as well as by hand. */
export default function ChatLaunch({ label, prompt }: { label: string; prompt: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("open-ask-claude", { detail: { prompt } }))}
      className="fixed bottom-4 right-4 z-40 md:bottom-auto md:top-3 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-red-700">✦ {label}</button>
  );
}
