// A swap writes no new document into an open webview: it keeps the page it shows, and `dev` says the new one is pending
import { until } from "#matrix/lib/wait.ts";

/**
 * Counts what was said so far of the view type's page. Call it before the edit; what it answers waits for one more.
 */
export async function pendingPage({ log, viewType }: { log: () => Promise<string>; viewType: string }) {
  const line = `Pending: ${viewType} keeps the page it shows`;
  async function count() {
    return (await log()).split(line).length - 1;
  }
  const before = await count();
  return () =>
    until({
      read: count,
      isMet: seen => Number(seen) > before
    });
}
