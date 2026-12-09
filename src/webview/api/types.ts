// The types of the page client, derived from `@types/vscode`: a member keeps its name, its arguments and its answer, with
// value classes as plain data, live objects as handles, events as subscriptions, and callbacks and tokens left out.
// The members that are never reachable (see `denylist.ts`) are left out of the types too
import type * as vscode from "vscode";

import type { WindowEvent, WindowMethod } from "#webview/window/schema/names.ts";

import type { DENIED_NAME_PARTS, DENIED_NAMESPACES, DENIED_PREFIXES } from "./denylist.ts";
import type { LocationDto, PositionDto, RangeDto, SelectionDto, UriDto } from "./dto.ts";

/** What stops a listener or ends a handle. */
export interface PageDisposable {
  dispose(): void;
  [Symbol.dispose](): void;
}

type AnyFunction = (...args: never[]) => unknown;

/** Whether `Type` has a method, as a class instance does: such a value cannot cross, so a handle stands for it. */
type HasMethod<Type> = {
  [Key in keyof Type]-?: Type[Key] extends AnyFunction ? Key : never;
}[keyof Type] extends never
  ? false
  : true;

type MethodKeys<Type> = {
  [Key in keyof Type]-?: Type[Key] extends AnyFunction ? Key : never;
}[keyof Type];

type DataKeys<Type> = Exclude<keyof Type, MethodKeys<Type>>;

/** What a page gets for a value VS Code gives. */
export type Wire<Type> = Type extends undefined | null | boolean | number | string | bigint | Uint8Array | Date
  ? Type
  : Type extends vscode.Uri
    ? UriDto
    : Type extends vscode.Selection
      ? SelectionDto
      : Type extends vscode.Range
        ? RangeDto
        : Type extends vscode.Position
          ? PositionDto
          : Type extends vscode.Location
            ? LocationDto
            : Type extends AnyFunction
              ? never
              : Type extends readonly (infer Item)[]
                ? Wire<Item>[]
                : HasMethod<Type> extends true
                  ? Handle<Type>
                  : { [Key in keyof Type as Type[Key] extends AnyFunction ? never : Key]: Wire<Type[Key]> };

/** What a page passes where VS Code takes a value. */
export type Arg<Type> = Type extends undefined | null | boolean | number | string | bigint | Uint8Array | Date
  ? Type
  : Type extends vscode.Uri
    ? UriDto
    : Type extends vscode.Selection
      ? SelectionDto
      : Type extends vscode.Range
        ? RangeDto
        : Type extends vscode.Position
          ? PositionDto
          : Type extends vscode.Location
            ? LocationDto
            : Type extends vscode.CancellationToken
              ? never
              : Type extends AnyFunction
                ? never
                : Type extends readonly (infer Item)[]
                  ? Arg<Item>[]
                  : HasMethod<Type> extends true
                    ? Handle<Type>
                    : { [Key in keyof Type]: Arg<Type[Key]> };

type Args<Parameters extends readonly unknown[]> = { [Index in keyof Parameters]: Arg<Parameters[Index]> };

type Answer<Type> = Promise<Wire<Awaited<Type>>>;

/** A live VS Code object kept by the host for the component that got it: ends with its scope, or by `dispose`. */
export interface Handle<Type> extends PageDisposable {
  readonly handle: string;
  readonly type: string;
  call<Key extends MethodKeys<Type>>(
    member: Key,
    ...args: Type[Key] extends (...args: infer Parameters) => unknown ? Args<Parameters> : never
  ): Type[Key] extends (...args: never[]) => infer Result ? Answer<Result> : never;
  get<Key extends DataKeys<Type>>(member: Key): Answer<Type[Key]>;
  set<Key extends DataKeys<Type>>(member: Key, value: Arg<Type[Key]>): Promise<void>;
}

/** An event: `listen` hears each value as data. */
export type EventMember<Type> = (listener: (event: Wire<Type>) => void) => PageDisposable;

/** A value of a namespace, read when asked. */
export interface ValueMember<Type> {
  get(): Answer<Type>;
}

type ApiMemberOf<Type> =
  Type extends vscode.Event<infer Payload>
    ? EventMember<Payload>
    : Type extends (...args: infer Parameters) => infer Result
      ? (...args: Args<Parameters>) => Answer<Result>
      : ValueMember<Type>;

type Capitalised<Name extends string> = Capitalize<Name>;
type PartOf = (typeof DENIED_NAME_PARTS)[number];
type PrefixOf = (typeof DENIED_PREFIXES)[number];

/** The names no page reaches in any namespace: the same rule as `denialOf`, which the runtime applies. */
type DeniedName = `${string}${PartOf | Capitalised<PartOf>}${string}` | `${PrefixOf}${string}`;

/** The members of `Namespace` the scoped window bridge answers instead, so the generic api leaves them out. */
type ScopedPath =
  | WindowMethod
  | WindowEvent
  | "commands.executeCommand"
  | "commands.getCommands"
  | "env.clipboard"
  | "workspace.fs"
  | "workspace.getConfiguration"
  | "workspace.createFileSystemWatcher";

type ScopedIn<Namespace extends string> = ScopedPath extends infer Path
  ? Path extends `${Namespace}.${infer Name}`
    ? Name
    : never
  : never;

type Reachable<Namespace extends string, Type> = {
  [
    Key in keyof Type as Key extends string ? (Key extends DeniedName | ScopedIn<Namespace> ? never : Key) : never
  ]: ApiMemberOf<Type[Key]>;
};

/** The namespaces of `vscode` that exist in `@types/vscode`; the generated tables list the same, which a test compares. */
type NamespaceName = Exclude<
  Extract<
    keyof typeof vscode,
    | "chat"
    | "commands"
    | "comments"
    | "env"
    | "extensions"
    | "l10n"
    | "languages"
    | "lm"
    | "notebooks"
    | "scm"
    | "tests"
    | "window"
    | "workspace"
    | "authentication"
    | "debug"
    | "tasks"
  >,
  (typeof DENIED_NAMESPACES)[number]
>;

/** The VS Code API as a page reaches it: `api.window.showInformationMessage(...)`, typed as the host's. */
export type PageApi = {
  readonly [Namespace in NamespaceName]: Reachable<Namespace, (typeof vscode)[Namespace]>;
};
