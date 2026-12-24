// What each route below the secret path answers
import type { companionRoutes } from "#commands/web-dev/staged.ts";
import { POST, QUERY, ROUTE } from "#runtime/web/protocol.ts";

import { hostEntrypoints, portable } from "./entrypoints.ts";
import type { EventQueue } from "./events.ts";
import { describe } from "./report.ts";
import type { Serving } from "./serving.ts";

/** One request of the loader. */
export interface Asked {
  route: string;
  query: URLSearchParams;
  method: string;
  body: string;
}

/** What `make` gives, or why there is none, which the host throws where it asked. */
async function made<Answer extends object>(make: () => Promise<Answer>) {
  try {
    return await make();
  } catch (error) {
    return { error: describe(error) };
  }
}

/** Answers one request; `undefined` for a route there is none of. */
export function answerRoutes({
  serving,
  events,
  companions
}: {
  serving: Serving;
  events: EventQueue;
  companions: ReturnType<typeof companionRoutes>;
}) {
  return async ({ route, query, method, body }: Asked) => {
    await serving.settled();
    const { options } = serving;
    switch (route) {
      case ROUTE.HELLO:
        return {
          epoch: events.epoch,
          root: portable(options.root),
          entrypoints: hostEntrypoints(options),
          swapMessage: options.swapMessage,
          originGlobal: options.originGlobal,
          origin: options.origin,
          polyfills: options.polyfills !== false
        };
      case ROUTE.NEXT:
        return events.next({
          known: Number(query.get(QUERY.EPOCH)),
          heldPlan: query.get(QUERY.PLAN) ?? "",
          settled: serving.settled
        });
      case ROUTE.APPLIED:
        events.applied();
        return {};
      case ROUTE.MODULE:
        return made(async () => ({ code: await serving.module(query.get(QUERY.ID) ?? "") }));
      case ROUTE.PLAN:
        return { text: companions.plan() };
      case ROUTE.LIST:
        return method === POST ? companions.writeList(body) : companions.readList();
      case ROUTE.TOUCH:
        return companions.touch(body);
      case ROUTE.RUNTIME:
        return made(async () => ({ code: await serving.runtime() }));
      case ROUTE.DEPENDENCY:
        return made(() => serving.dependency(query.get(QUERY.URL) ?? ""));
      case ROUTE.RESOLVE:
        return made(async () => ({
          id: await serving.resolve({
            specifier: query.get(QUERY.SPECIFIER) ?? "",
            importer: query.get(QUERY.IMPORTER) ?? ""
          })
        }));
      default:
        return undefined;
    }
  };
}
