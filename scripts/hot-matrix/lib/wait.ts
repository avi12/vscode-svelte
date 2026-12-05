import { setTimeout as delay } from "node:timers/promises";

const POLL_MILLISECONDS = 200;
const PATIENCE_MILLISECONDS = 20_000;

/** What {@link until} last saw when it gave up. */
class Unmet extends Error {}

/**
 * Asks `read` until `isMet` accepts its answer, and returns that answer.
 *
 * @throws {Unmet} With the last answer, when none was accepted in time.
 */
export async function until<Seen>({
  read,
  isMet,
  patience = PATIENCE_MILLISECONDS
}: {
  read: () => Promise<Seen>;
  isMet: (seen: Seen) => boolean;
  patience?: number;
}) {
  const deadline = Date.now() + patience;
  let last = "nothing";
  while (Date.now() < deadline) {
    try {
      const seen = await read();
      if (isMet(seen)) {
        return seen;
      }

      last = JSON.stringify(seen) ?? "undefined";
    } catch (error) {
      last = String(error);
    }

    await delay(POLL_MILLISECONDS);
  }

  throw new Unmet(`last seen ${last}`);
}
