// What the kept resources check of the VS Code values they read by name, and of what the extension passes them

import type {
  CancellationToken,
  CancellationTokenSource,
  CustomEditorProvider,
  Pseudoterminal,
  Uri,
  WebviewPanel
} from "vscode";

import type { HandoffCustomEditorProvider } from "#entrypoint/define.ts";
import type { HandoffPseudoterminal } from "#entrypoint/registrations/ui.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isFunction, isObject } from "#runtime/shared/zod/shapes.ts";

import type { Register } from "./opened/command-runs.ts";
import type { Resource } from "./resources.ts";

const NO_MEMBERS: Readonly<Record<PropertyKey, unknown>> = Object.freeze({});

/** The members of a value whose shape is unknown; one that is no object has none. */
export function membersOf(value: unknown) {
  return isObject(value) ? value : NO_MEMBERS;
}

/** Calls the member of this name on its own object. */
export function callMember({ target, name, args }: { target: unknown; name: string; args: unknown[] }) {
  const member = membersOf(target)[name];
  if (!isFunction(member)) {
    throw new TypeError(`This VS Code does not offer ${name}`);
  }

  return member.apply(target, args);
}

function hasMethods({ value, names }: { value: unknown; names: readonly string[] }) {
  const members = membersOf(value);
  return names.every(name => typeof members[name] === "function");
}

function hasHandoff({ value, names }: { value: unknown; names: readonly string[] }) {
  const hasVersion = typeof membersOf(value)["handoffVersion"] === "number";
  return (
    hasVersion &&
    hasMethods({
      value,
      names
    })
  );
}

export const isResource = lazyGuard(z =>
  z.custom<Resource>(value =>
    hasMethods({
      value,
      names: ["dispose"]
    })
  )
);

export const isCancellationSourceClass = lazyGuard(z =>
  z.custom<new () => CancellationTokenSource>(value => typeof value === "function")
);

export const isCancellationToken = lazyGuard(z =>
  z.custom<CancellationToken>(value =>
    hasMethods({
      value,
      names: ["onCancellationRequested"]
    })
  )
);

export const isCommands = lazyGuard(z => z.custom<{ registerCommand?: Register }>(value => isObject(value)));

export const isPseudoterminal = lazyGuard(z => z.custom<Pseudoterminal>(value => isObject(value)));

export const isHandoffPseudoterminal = lazyGuard(z =>
  z.custom<HandoffPseudoterminal>(value =>
    hasHandoff({
      value,
      names: ["handoff", "adopt"]
    })
  )
);

export const isHandoffProvider = lazyGuard(z =>
  z.custom<HandoffCustomEditorProvider>(value =>
    hasHandoff({
      value,
      names: ["handoff", "adopt", "undoEdit", "redoEdit"]
    })
  )
);

export const isBackupProvider = lazyGuard(z =>
  z.custom<CustomEditorProvider>(value =>
    hasMethods({
      value,
      names: ["backupCustomDocument"]
    })
  )
);

export const isWebviewPanel = lazyGuard(z => z.custom<WebviewPanel>(value => isObject(value)));

export const isUriClass = lazyGuard(z =>
  z.custom<Pick<typeof Uri, "joinPath">>(
    value => (typeof value === "function" || isObject(value)) && "joinPath" in value
  )
);
