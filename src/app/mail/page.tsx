import { redirect } from "next/navigation";

// The app's Mail page is retired: the work on mail is done in Gmail (chips and the "0 ..." labels). The original page is saved in data/mail-page.before-removal.tsx.txt.
export const dynamic = "force-dynamic";
export default function MailPage() {
  redirect("/");
}
