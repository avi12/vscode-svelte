// A page's requests to its host and the answers that settle them; the web bridge and `chrome.*` differ in names only
import * as z from "zod/mini";

/** The host's answer to one request: a result, or the error's name and message. */
export const answerSchema = z.object({
  id: z.string(),
  result: z.optional(z.unknown()),
  error: z.optional(
    z.object({
      name: z.string(),
      message: z.string()
    })
  )
});

/** One answer of the host. */
type Answer = z.infer<typeof answerSchema>;

/** Sends requests under `requestKey` and settles each when its answer comes. */
export function createRequests({
  post,
  requestKey,
  toError
}: {
  post: (message: unknown) => void;
  requestKey: string;
  toError: (error: { name: string; message: string }) => Error;
}) {
  const pending = new Map<string, PromiseWithResolvers<unknown>>();
  /** Distinct from the ids of this page before a reload. */
  const session = crypto.randomUUID();
  let calls = 0;

  return {
    pending,
    /** Sends one request; the promise settles with its answer. */
    call({ method, args }: { method: string; args?: unknown }) {
      const id = `${session}.${calls++}`;
      const answer = Promise.withResolvers<unknown>();
      pending.set(id, answer);
      post({
        [requestKey]: {
          id,
          method,
          args
        }
      });
      return answer.promise;
    },
    /** Settles the request an answer is for. */
    settle(answer: Answer) {
      const waiting = pending.get(answer.id);
      pending.delete(answer.id);

      if (answer.error === undefined) {
        waiting?.resolve(answer.result);
        return;
      }

      waiting?.reject(toError(answer.error));
    }
  };
}
