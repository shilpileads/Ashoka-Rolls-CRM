import { redirect } from "next/navigation";

// Recent activity is the dashboard tracker itself (same rows and columns), showing the 30 most recently active transactions with the last action highlighted.
export const dynamic = "force-dynamic";
export default function ActivityPage() {
  redirect("/?view=activity&period=all&tally=all&m=all");
}
