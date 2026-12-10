// One way in for everything built on the page client (the parity layers, the stores): a member by its path
// (`env.clipboard.readText`), answered by the scoped window bridge where that has the member, and by the generic api
// otherwise. The caller never learns which
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { Kind } from "#shared/api/api.ts";
import { denialOf } from "#webview/api/denylist.ts";
import { isCallable, isObject } from "#webview/api/guards.ts";
import { MEMBERS } from "#webview/api/members.ts";
import { hostFetch } from "#webview/window/fetch.ts";
import { commands, env, window as legacyWindow, workspace } from "#webview/window/window.ts";

import { createCaller } from "./caller.ts";
import { pageScope } from "./scope.ts";
import type { ApiScope } from "./scope.ts";

/** A page's way to the host's `vscode` members, by path. */
export interface PagePort {
  /** Calls a function member, or reads a value member when it takes no `args`. */
  call(member: string, args?: readonly unknown[]): Promise<unknown>;
  /** Listens to an event member; returns what stops it. */
  subscribe(member: string, listener: (value: unknown) => void): () => void;
}

/** The scoped bridge's own members, by the namespace they sit in: what the generic api refuses and this port routes. */
const SCOPED: Readonly<Record<string, unknown>> = {
  window: legacyWindow,
  env,
  commands,
  workspace,
  fetch: hostFetch
};

const isStopper = createGuard(z.looseObject({ dispose: z.custom<() => void>(value => isCallable(value)) }));

/** The scoped bridge's function for `path`, when it is the one that serves it. */
function scopedFunction(path: string) {
  const [namespace = "", ...names] = path.split(".");
  let found: unknown = SCOPED[namespace];
  for (const name of names) {
    found = isObject(found) ? found[name] : undefined;
  }

  return isCallable(found) ? found : undefined;
}

/** Whether the generic api would refuse `path` because the scoped bridge answers it. */
function isScoped(path: string) {
  const entry = MEMBERS.get(path);
  const [namespace = "", name = ""] = path.split(".");
  return (
    scopedFunction(path) !== undefined &&
    (entry === undefined ||
      denialOf({
        namespace,
        name
      }) !== undefined)
  );
}

/** The port of `scope`, or of the page when none is given. */
export function createPort(scope: ApiScope = pageScope()) {
  const caller = createCaller(scope);
  const port: PagePort = {
    call(member, args = []) {
      const scoped = scopedFunction(member);
      const isRouted = scoped !== undefined && isScoped(member);
      if (isRouted) {
        return Promise.resolve(scoped(...args));
      }

      return MEMBERS.get(member)?.member.kind === Kind.VALUE ? caller.get(member) : caller.call(member, ...args);
    },
    subscribe(member, listener) {
      const scoped = scopedFunction(member);
      const isRouted = scoped !== undefined && isScoped(member);
      if (isRouted) {
        const stopper: unknown = scoped(listener);
        return () => (isStopper(stopper) ? stopper.dispose() : undefined);
      }

      return caller.listen(member, listener).dispose;
    }
  };
  return port;
}
