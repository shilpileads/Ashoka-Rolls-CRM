import { redirect } from "next/navigation";

/** The Updates page was taken out: new enquiries and customer mail are on Mail, every document is on the dashboard tracker and Quotations. */
export default function Updates() {
  redirect("/");
}
