// The answer to a page's check on a call the host no longer runs: both bridges say it the same way
export const INTERRUPTED = "The extension host stopped answering this call";

/** Answers an error for call `id` when the host is not running it, which a page reads as a call that was lost. */
export function failUnlessRunning({
  isRunning,
  session,
  id,
  fail
}: {
  isRunning: boolean;
  session: string;
  id: number;
  fail: (answer: { session: string; id: number; error: string }) => unknown;
}) {
  if (!isRunning) {
    void fail({
      session,
      id,
      error: INTERRUPTED
    });
  }
}
