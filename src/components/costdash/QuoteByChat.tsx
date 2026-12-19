"use client";

/** "Quotation without costing, by chat": opens the chat with the request already written, for this enquiry. The chat asks for the price of each roller (never guesses one), then proposes the quotation for the person to confirm. */
export default function QuoteByChat({ enquiryId, className }: { enquiryId: number; className?: string }) {
  const prompt = `Make a quotation for enquiry ${enquiryId} without a costing. Look up its roller lines (roller, size, quantity, coating) and tell me what you found in a few words. Ask me for the price of each roller (or one price for all) and anything else that is missing (sales manager, validity, delivery, payment). Then propose the quotation for me to confirm.`;
  return (
    <button type="button" className={className} title="Skip the costing: tell the chat the prices and it makes the quotation (you press Do it to confirm)"
      onClick={() => window.dispatchEvent(new CustomEvent("open-ask-claude", { detail: { prompt } }))}>
      Quotation by chat · no costing
    </button>
  );
}
