// Runs once when the server starts: pre-computes the dashboard so the first visit is instant too.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // live marketing@ mail: check every few minutes once the Google key is in place
  try { (await import("./lib/mailSync")).startMailTimer(); } catch { /* not connected yet */ }
  // rebuild the heavy tracker lists in the background after edits (see clearCache) and every 10 minutes, so no click waits for them
  const warm = async () => {
    const { enquiryRows } = await import("./lib/rows");
    const { segmentOptions, listClientsForPicker, listSalesManagers } = await import("./lib/data");
    const { industryOptions } = await import("./lib/dashboardData");
    await Promise.all([enquiryRows(null, null), enquiryRows(null, null, "withmgr"), segmentOptions(), industryOptions(), listSalesManagers(), listClientsForPicker()]);
  };
  (globalThis as unknown as { __rewarm?: () => Promise<void> }).__rewarm = warm;
  setInterval(() => { void warm().catch(() => {}); }, 600_000);
  setTimeout(async () => {
    try {
      const { parseFilters } = await import("./lib/filters");
      const { dashboardFor, managerScorecard, industryOptions } = await import("./lib/dashboardData");
      const { segmentOptions, listClientsForPicker, listSalesManagers, listUsers } = await import("./lib/data");
      await Promise.all([segmentOptions(), listClientsForPicker(), listSalesManagers(), listUsers(), industryOptions()]);
      const { listEnquiries, countEnquiries } = await import("./lib/data");
      const { trackerRows, clientRows } = await import("./lib/tracker");
      await Promise.all([listEnquiries({ limit: 50, offset: 0 }), countEnquiries({})]);
      const all = parseFilters({ period: "all" }).f;
      await trackerRows(all, { limit: 50, offset: 0 });
      await clientRows(all, { limit: 50, offset: 0 });
      for (const period of ["fy0", "all"]) {
        const { f } = parseFilters({ period });
        await dashboardFor(f);
        await managerScorecard(f);
      }
    } catch {
      /* warm-up is best effort */
    }
    // then open the heavy pages once from inside, so the first real click is already quick
    const base = `http://127.0.0.1:${process.env.PORT ?? 3100}`;
    for (const u of ["/?tally=all&period=all&m=all", "/", "/clients", "/clients?tally=all", "/jobwork", "/quotes", "/quotedesk"]) {
      try { await fetch(base + u, { cache: "no-store", signal: AbortSignal.timeout(60_000) }).then((r) => r.arrayBuffer()); } catch { /* best effort */ }
    }
  }, 1500);
}
