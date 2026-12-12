// Rewrites where a host module suspends (`await`, `yield`, `for await`) for the web runner, which carries the scope of
// the suspending code over it. The rewriting is `vscode-web await-scopes`, which this asks one line at a time
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import * as z from "zod";

import { runnableCopy } from "#runtime/native/runnable-copy.ts";
import { AWAIT_HOOKS } from "#runtime/web/protocol.ts";

/** The argument that makes `vscode-web` the service of the rewriting. */
const SERVICE_COMMAND = "await-scopes";

const answerSchema = z.object({
  id: z.number(),
  code: z.string().optional(),
  error: z.string().optional()
});

/** Starts the service of `binary`; ends it with {@link ScopeService.close}. */
export function startScopeService(binary: string) {
  const child = spawn(runnableCopy({ binary }), [SERVICE_COMMAND], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map<number, PromiseWithResolvers<string>>();
  let counter = 0;
  let ended: Error | undefined;

  function end(reason: Error) {
    ended = reason;
    for (const waiting of pending.values()) {
      waiting.reject(reason);
    }
    pending.clear();
  }

  createInterface({ input: child.stdout }).on("line", line => {
    const answer = answerSchema.safeParse(JSON.parse(line));
    const data = answer.data;
    const waiting = data ? pending.get(data.id) : undefined;
    if (!data || !waiting) {
      return;
    }

    pending.delete(data.id);

    if (data.code === undefined) {
      waiting.reject(new Error(data.error ?? "the scope service answered nothing"));
      return;
    }

    waiting.resolve(data.code);
  });
  child.stdin.on("error", end);
  child.on("error", end);
  child.on("close", () => end(new Error("the scope service ended")));

  return {
    /** `code`, the body of an async function, with each suspension wrapped; no line moves. */
    keepScopeOverAwaits(code: string) {
      if (ended) {
        return Promise.reject(ended);
      }

      counter += 1;
      const waiting = Promise.withResolvers<string>();
      pending.set(counter, waiting);
      child.stdin.write(
        `${JSON.stringify({
          id: counter,
          code,
          pause: AWAIT_HOOKS.PAUSE,
          resume: AWAIT_HOOKS.RESUME
        })}\n`
      );
      return waiting.promise;
    },
    close() {
      child.stdin.end();
    }
  };
}

/** What {@link startScopeService} gives. */
export type ScopeService = ReturnType<typeof startScopeService>;
