import { addContact } from "@/lib/contactActions";

const box = "w-full rounded-md border border-stone-300 bg-white px-2 py-1 text-[12.5px] text-stone-950";

/** A small closed card: "+ Add contact". Prefill name / email / title / phone when it comes from a mail signature. */
export default function AddContact({ clientId, enquiryId, back, prefill, label = "+ Add a contact" }: {
  clientId?: number | null; enquiryId?: number | null; back: string; label?: string;
  prefill?: { name?: string | null; email?: string | null; designation?: string | null; phone?: string | null };
}) {
  return (
    <details className="group mt-2 rounded-lg border border-stone-300 bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1 text-[12px] font-semibold text-sky-800 [&::-webkit-details-marker]:hidden">{label}</summary>
      <form action={addContact} className="grid gap-2 border-t border-stone-200 p-2 sm:grid-cols-2">
        {clientId ? <input type="hidden" name="client_id" value={clientId} /> : null}
        {enquiryId ? <input type="hidden" name="enquiry_id" value={enquiryId} /> : null}
        <input type="hidden" name="back" value={back} />
        <label className="text-[11px] font-medium text-stone-800">Name<input name="name" defaultValue={prefill?.name ?? ""} className={box} /></label>
        <label className="text-[11px] font-medium text-stone-800">Job title<input name="designation" defaultValue={prefill?.designation ?? ""} className={box} /></label>
        <label className="text-[11px] font-medium text-stone-800">Email 1<input name="email" type="email" defaultValue={prefill?.email ?? ""} className={box} /></label>
        <label className="text-[11px] font-medium text-stone-800">Phone 1<input name="phone" defaultValue={prefill?.phone ?? ""} className={box} /></label>
        <label className="text-[11px] font-medium text-stone-800">Email 2 (optional)<input name="email2" type="email" className={box} /></label>
        <label className="text-[11px] font-medium text-stone-800">Phone 2 (optional)<input name="phone2" className={box} /></label>
        <div className="sm:col-span-2"><button className="rounded-md bg-stone-900 px-3 py-1 text-[12px] font-semibold text-white hover:bg-stone-700">Save contact</button></div>
      </form>
    </details>
  );
}
