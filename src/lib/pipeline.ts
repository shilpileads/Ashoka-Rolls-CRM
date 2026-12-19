import { classifyConversations, applyTriage } from "./triage";
import { confirmPayments, fillGapsFromMails, matchInvoices, matchPurchaseOrders } from "./matching";
import { reconcileAll } from "./reconcile";

/** Everything, in order: sort the loose mails, make what they prove, tie the records together, bring every status up to date. */
export async function runFullSync(log: (s: string) => void): Promise<void> {
  log("1/7 sorting loose mails (customer / vendor / junk)"); await classifyConversations(log);
  log("2/7 creating companies and enquiries for real customers"); await applyTriage(log);
  log("3/7 making quotation / PO / PI records from the linked mails"); await fillGapsFromMails(log);
  log("4/7 matching POs to the right enquiry"); await matchPurchaseOrders(log);
  log("5/7 matching tax invoices to their enquiry"); await matchInvoices(log);
  log("6/7 confirming payments from payment advices"); await confirmPayments(log);
  log("7/7 bringing every status up to date"); await reconcileAll();
  log("DONE");
}
