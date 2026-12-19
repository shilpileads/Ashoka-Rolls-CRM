import { PageHead } from "@/components/ui";
import AiQuoteBox from "@/components/AiQuoteBox";

export const dynamic = "force-dynamic";

export default function QuoteByWords() {
  return (
    <>
      <PageHead title="Quotation in plain words" sub="Say who it is for, what rollers, sizes and coating, and the rate. The company, number, unit, prices and terms are filled from your own data, and the PDF is ready to download." />
      <div className="max-w-3xl space-y-3">
        <AiQuoteBox button="Make the quotation" placeholder={"Example:\nquotation for BILT - Ballarpur Industries Ltd, Yamunanagar, dated 21st, recoating size press top roll - ash rock 600 x 3180, and bottom same size with ash mate. Take Rs 8 per sq cm. From Ghaziabad. Delivery 20 days from receipt of rollers."} />
        <div className="rounded-lg bg-stone-50 px-3 py-2 text-[12.5px] text-stone-600">
          <b>You can say:</b> the company and town, the date, a number if you want a particular one, the unit (Ghaziabad or Ahmedabad), each roller with its coating and size, the rate per sq cm (or &ldquo;minimum&rdquo; or a fixed price each), and any term (delivery, payment, validity). Anything you leave out is filled with your usual wording. Anything the AI had to guess is listed on the quotation for you to check. It stays a draft until the MD says OK.
        </div>
      </div>
    </>
  );
}
