// What the kept resources check of the VS Code values they read by name, and of what the extension passes them

import type {
  CancellationToken,
  CancellationTokenSource,
  CustomEditorProvider,
  CustomReadonlyEditorProvider,
  Pseudoterminal,
  Uri,
  WebviewPanel
} from "vscode";
import type * as mini from "zod/mini";

import type { HandoffCustomEditorProvider } from "#entrypoint/define.ts";
import type { HandoffPseudoterminal } from "#entrypoint/registrations/ui.ts";
import { lazyGuard, lazyShape } from "#runtime/shared/zod/guard.ts";
import { isFunction, membersOf, method } from "#runtime/shared/zod/shapes.ts";

import type { Register } from "./opened/command-runs.ts";
import type { Resource } from "./resources.ts";

/** Calls the member of this name on its own object. */
export function callMember({ target, name, args }: { target: unknown; name: string; args: unknown[] }) {
  const member = membersOf(target)[name];
  if (!isFunction(member)) {
    throw new TypeError(`This VS Code does not offer ${name}`);
  }

  return member.apply(target, args);
}

/** Members that are called, by name. */
function methods<Name extends string>({ z, names }: { z: typeof mini; names: readonly Name[] }) {
  const shape = method(z);
  return Object.fromEntries(names.map(name => [name, shape]));
}

const DOCUMENT_METHODS = ["openCustomDocument", "resolveCustomEditor"] as const;
const EDIT_METHODS = [
  "saveCustomDocument",
  "saveCustomDocumentAs",
  "revertCustomDocument",
  "backupCustomDocument",
  "onDidChangeCustomDocument"
] as const;

export const isDocumentProvider = lazyGuard(z => {
  const shape = z.looseObject(
    methods({
      z,
      names: DOCUMENT_METHODS
    })
  );
  return z.custom<CustomReadonlyEditorProvider>(value => shape.safeParse(value).success);
});

export const isEditableProvider = lazyGuard(z => {
  const shape = z.looseObject(
    methods({
      z,
      names: [...DOCUMENT_METHODS, ...EDIT_METHODS]
    })
  );
  return z.custom<CustomEditorProvider>(value => shape.safeParse(value).success);
});

export const isResource = lazyShape<Resource>(z => ({
  dispose: method(z),
  exitStatus: z.optional(z.unknown()),
  selector: z.optional(z.unknown())
}));

export const isCancellationSourceClass = lazyGuard(z =>
  z.custom<new () => CancellationTokenSource>(value => typeof value === "function")
);

export const isCancellationToken = lazyShape<CancellationToken>(z => ({
  isCancellationRequested: z.boolean(),
  onCancellationRequested: method(z)
}));

export const isCommands = lazyShape<{ registerCommand?: Register }>(z => ({
  registerCommand: z.optional(method(z))
}));

function pseudoterminalShape(z: typeof mini) {
  return {
    onDidWrite: method(z),
    onDidOverrideDimensions: z.optional(method(z)),
    onDidClose: z.optional(method(z)),
    onDidChangeName: z.optional(method(z)),
    open: method(z),
    close: method(z),
    handleInput: z.optional(method(z)),
    setDimensions: z.optional(method(z))
  };
}

export const isPseudoterminal = lazyShape<Pseudoterminal>(pseudoterminalShape);

export const isHandoffPseudoterminal = lazyShape<HandoffPseudoterminal>(z => ({
  ...pseudoterminalShape(z),
  handoffVersion: z.number(),
  handoff: method(z),
  adopt: method(z)
}));

export const isHandoffProvider = lazyGuard(z => {
  const shape = z.looseObject({
    ...methods({
      z,
      names: [...DOCUMENT_METHODS, ...EDIT_METHODS, "handoff", "adopt", "undoEdit", "redoEdit"]
    }),
    handoffVersion: z.number()
  });
  return z.custom<HandoffCustomEditorProvider>(value => shape.safeParse(value).success);
});

export const isWebviewPanel = lazyGuard(z => {
  // Each is read only where it is there
  const shape = z.looseObject({
    webview: z.optional(z.looseObject({})),
    onDidDispose: z.optional(method(z)),
    dispose: z.optional(method(z))
  });
  return z.custom<WebviewPanel>(value => shape.safeParse(value).success);
});

export const isUriClass = lazyGuard(z =>
  z.custom<Pick<typeof Uri, "joinPath">>(value => typeof membersOf(value)["joinPath"] === "function")
);
