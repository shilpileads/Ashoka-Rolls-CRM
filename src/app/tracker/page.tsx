import { redirect } from "next/navigation";

// The old tracker is retired: the Clients page (companies, with health and drill-down) replaces it.
export default function Tracker() {
  redirect("/clients");
}
