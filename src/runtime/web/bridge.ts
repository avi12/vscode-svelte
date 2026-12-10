// The requests a web session sends to the dev bridge

import type { CompanionIo } from "#runtime/companions/extensions/reconcile.ts";

import { planKey, POST, QUERY, ROUTE } from "./protocol.ts";
import type { CodeAnswer } from "./protocol.ts";

/** A web extension host's `getExtension` sees no companion, so VS Code is given this long to follow its list. */
const FOLLOW_MILLISECONDS = 1000;

/** The channel to the dev server: its events and the requests sent to it. */
export function createBridge(url: string) {
  async function ask({
    route,
    query = {},
    method = "GET",
    body
  }: {
    route: string;
    query?: Record<string, string>;
    method?: string;
    body?: unknown;
  }) {
    const search = new URLSearchParams(query).toString();
    const response = await fetch(`${url}/${route}?${search}`, {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body)
      })
    });
    if (!response.ok) {
      throw new Error(`The dev bridge answered ${response.status} to ${route}`);
    }

    return response.json();
  }

  async function code({ route, query }: { route: string; query: Record<string, string> }) {
    const answer: CodeAnswer = await ask({
      route,
      query
    });
    if ("error" in answer) {
      throw new Error(answer.error);
    }

    return answer.code;
  }

  const companions: CompanionIo = {
    readList: () => ask({ route: ROUTE.LIST }),
    changeList: async change =>
      ask({
        route: ROUTE.LIST,
        method: POST,
        body: change(await ask({ route: ROUTE.LIST }))
      }),
    touch: async files =>
      files.length > 0 &&
      ask({
        route: ROUTE.TOUCH,
        method: POST,
        body: files
      }),
    followMilliseconds: FOLLOW_MILLISECONDS,
    // A web worker's `Uri.file` takes no `\`
    locate: location => location.replaceAll("\\", "/")
  };

  return {
    hello: () => ask({ route: ROUTE.HELLO }),
    next: ({ epoch, plan }: { epoch: number; plan: string }) =>
      ask({
        route: ROUTE.NEXT,
        query: {
          [QUERY.EPOCH]: String(epoch),
          [QUERY.PLAN]: planKey(plan)
        }
      }),
    plan: () => ask({ route: ROUTE.PLAN }),
    companions,
    applied: () =>
      ask({
        route: ROUTE.APPLIED,
        method: POST
      }),
    module: (id: string) =>
      code({
        route: ROUTE.MODULE,
        query: {
          [QUERY.ID]: id
        }
      }),
    dependency: (file: string) =>
      code({
        route: ROUTE.DEPENDENCY,
        query: {
          [QUERY.URL]: file
        }
      })
  };
}
