// Runs one call of the generic api against the `vscode` module: finds the member, turns the page's data into VS Code's
// values, calls, and turns the answer into data
import { Kind } from "#shared/api/api.ts";
import { isHandleMemberDenied } from "#webview/api/denylist.ts";
import { isCallable as isFunction, isObject } from "#webview/api/guards.ts";
import { API_OP, API_TARGET_KIND } from "#webview/api/protocol.ts";
import type { ApiTarget } from "#webview/api/protocol.ts";

import { resolveMember } from "./allowance.ts";
import type { ApiAllowance } from "./allowance.ts";
import type { HandleStore } from "./handles.ts";
import { fromWire, toWire } from "./marshal.ts";
import type { ValueClasses } from "./marshal.ts";

/** The `vscode` module as far as the api bridge reads it: its namespaces. */
export type ApiModule = Readonly<Record<string, unknown>>;

/** What a call needs. */
interface Dispatching {
  module: ApiModule;
  classes: ValueClasses;
  store: HandleStore;
  allow: ApiAllowance | undefined;
  scope: string;
}

/** The namespace object and member of `path`, once the allowance and the denylist have let it through. */
function locate({ module, allow, path }: Pick<Dispatching, "module" | "allow"> & { path: string }) {
  const { refusal, member } = resolveMember({
    allow,
    path
  });
  if (member === undefined) {
    throw new Error(refusal);
  }

  const owner = module[member.namespace];
  if (!isObject(owner)) {
    throw new Error(`This VS Code has no ${member.namespace}`);
  }

  return {
    owner,
    member,
    value: owner[member.member.name]
  };
}

/** Runs a call on a namespace member or on a handle's object. */
export async function invoke({ target, ...dispatching }: Dispatching & { target: ApiTarget }) {
  const { classes, store, scope } = dispatching;
  const marshalling = {
    classes,
    store,
    scope
  };
  const args = target.args.map(value =>
    fromWire({
      ...marshalling,
      value
    })
  );
  if (target.kind === API_TARGET_KIND.HANDLE) {
    return toWire({
      ...marshalling,
      value: await onHandle({
        target,
        args,
        object: store.resolve({
          scope,
          handle: target.handle
        })
      })
    });
  }

  const { owner, member, value } = locate({
    ...dispatching,
    path: target.path
  });
  if (target.op === API_OP.SET) {
    throw new Error(`${member.path} cannot be set`);
  }

  if (member.member.kind === Kind.EVENT) {
    throw new Error(`${member.path} is an event: listen to it`);
  }

  const isRead = target.op === API_OP.GET || member.member.kind === Kind.VALUE;
  if (isRead) {
    return toWire({
      ...marshalling,
      value
    });
  }

  if (!isFunction(value)) {
    throw new Error(`This VS Code has no ${member.path}`);
  }

  return toWire({
    ...marshalling,
    value: await value.apply(owner, args)
  });
}

async function onHandle({
  target,
  args,
  object
}: {
  target: Extract<ApiTarget, { kind: typeof API_TARGET_KIND.HANDLE }>;
  args: unknown[];
  object: unknown;
}) {
  if (!isObject(object)) {
    throw new Error("The handle was released");
  }

  const { member, op } = target;
  if (isHandleMemberDenied(member)) {
    throw new Error(`${member} is never reachable from a page`);
  }

  const value = object[member];
  if (op === API_OP.SET) {
    const canSet = member in object && !isFunction(value);
    if (!canSet) {
      throw new Error(`${member} cannot be set`);
    }

    object[member] = args[0];
    return undefined;
  }

  if (op === API_OP.GET) {
    return isFunction(value) ? undefined : value;
  }

  if (!isFunction(value)) {
    throw new Error(`${member} is not a function`);
  }

  return value.apply(object, args);
}

/** Starts listening to an event: `emit` hears each value as data. Returns what ends it. */
export function listen({
  path,
  emit,
  ...dispatching
}: Dispatching & {
  path: string;
  emit(value: unknown): void;
}) {
  const { owner, member, value } = locate({
    ...dispatching,
    path
  });
  const isEvent = member.member.kind === Kind.EVENT && isFunction(value);
  if (!isEvent) {
    throw new Error(`${member.path} is not an event`);
  }

  const { classes, store, scope } = dispatching;
  const disposable: unknown = value.apply(owner, [
    (event: unknown) =>
      emit(
        toWire({
          classes,
          store,
          scope,
          value: event
        })
      )
  ]);
  return disposable;
}
