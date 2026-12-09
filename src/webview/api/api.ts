// `vscode-svelte/api`: the VS Code API in a page, with the names and types of the host's. The members come from the
// generated tables, so a new `@types/vscode` member needs no code here. What an extension's `allow.api` names is what the host answers
import { Kind } from "#shared/api/api.ts";
import { createCaller } from "#webview/api/page/caller.ts";
import type { MemberCaller } from "#webview/api/page/caller.ts";
import { pageScope } from "#webview/api/page/scope.ts";
import type { ApiScope } from "#webview/api/page/scope.ts";

import { MEMBERS, NAMESPACES } from "./members.ts";
import type { PageApi } from "./types.ts";

export { createScope, pageScope } from "#webview/api/page/scope.ts";
export type { ApiScope } from "#webview/api/page/scope.ts";
export type { Arg, EventMember, Handle, PageApi, PageDisposable, ValueMember, Wire } from "./types.ts";
export type { HandleDto, LocationDto, PositionDto, RangeDto, SelectionDto, UriDto } from "./dto.ts";
export { createPort } from "#webview/api/page/port.ts";
export type { PagePort } from "#webview/api/page/port.ts";
export { createCaller } from "#webview/api/page/caller.ts";
export type { MemberCaller } from "#webview/api/page/caller.ts";

/** One member's page-side function, by its kind. */
function memberOf({ path, kind, caller }: { path: string; kind: string; caller: MemberCaller }) {
  if (kind === Kind.EVENT) {
    return (listener: (event: unknown) => void) => caller.listen(path, listener);
  }

  if (kind === Kind.VALUE) {
    return { get: () => caller.get(path) };
  }

  return (...args: unknown[]) => caller.call(path, ...args);
}

/** The reachable stable members of a namespace by name. */
function namespaceOf({ namespace, caller }: { namespace: string; caller: MemberCaller }) {
  return Object.fromEntries(
    [...MEMBERS.values()]
      .filter(
        entry => entry.namespace === namespace && entry.denial === undefined && entry.member.proposal === undefined
      )
      .map(({ path, member }) => [
        member.name,
        memberOf({
          path,
          kind: member.kind,
          caller
        })
      ])
  );
}

/** Every namespace that has a reachable member. */
function buildApi(caller: MemberCaller) {
  const entries: [string, Record<string, unknown>][] = NAMESPACES.map(namespace => [
    namespace,
    namespaceOf({
      namespace,
      caller
    })
  ]);
  return Object.fromEntries(entries.filter(([, members]) => Object.keys(members).length > 0));
}

/**
 * The VS Code API for the components of `scope`, or of the page when none is given. Events and handles end with
 * the scope; call it once per component and `scope.dispose()` in its `onDestroy`.
 */
export function createApi(scope?: ApiScope): PageApi;
export function createApi(scope: ApiScope = pageScope()) {
  return buildApi(createCaller(scope));
}
