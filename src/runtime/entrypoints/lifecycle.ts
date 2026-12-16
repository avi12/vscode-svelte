// How an entrypoint starts and stops, the same in the development loader and in the built extension.

import type { ExtensionContext } from "vscode";
import type * as vscodeTypes from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";
import type { EntrypointKind } from "#entrypoint/define.ts";
import { announceRealStop } from "#runtime/shared/suspension.ts";

import { startImplicitKeywords } from "./implicit-keywords.ts";
import { register, REGISTRATIONS } from "./registrations.ts";
import type { FetchAs } from "./registrations.ts";
import type { PackOptions } from "./symbol-docs/packs.ts";

type Vscode = typeof vscodeTypes;
type Kinds = typeof EntrypointKind;

/** The one kind that registers nothing itself. */
const EXTENSION = "extension" satisfies Kinds["EXTENSION"];

/**
 * What a define function returns: its `kind` says which, and so what else it holds. Checked without zod, which a built
 * extension, where this runs too, does not give the runtime.
 */
function isEntrypoint(value: unknown): value is Entrypoint {
  const kinds: Set<unknown> = new Set([EXTENSION, ...Object.keys(REGISTRATIONS)]);
  return typeof value === "object" && value !== null && "kind" in value && kinds.has(value.kind);
}

/** The definition an entrypoint module exports by default. */
export function definitionOf({ name, exported }: { name: string; exported: unknown }) {
  const definition =
    typeof exported === "object" && exported !== null && "default" in exported ? exported.default : undefined;
  if (!isEntrypoint(definition)) {
    throw new Error(`The entrypoint ${name} must export by default what a define function of vscode-svelte returns`);
  }

  return definition;
}

/**
 * Activates an entrypoint.
 * @returns What its `activate` returned
 */
export async function activateEntrypoint({
  vscode,
  definition,
  context,
  fetchAs
}: {
  vscode: Vscode;
  definition: Entrypoint;
  context: ExtensionContext;
  /** The relay's `fetch`, in `dev`. */
  fetchAs?: FetchAs;
}) {
  if (definition.kind === EXTENSION) {
    return definition.activate(context);
  }

  context.subscriptions.push(
    register({
      vscode,
      definition,
      context,
      fetchAs
    })
  );
  return undefined;
}

/** Runs what an entrypoint does before it is removed. */
export async function deactivateEntrypoint(definition: Entrypoint | undefined) {
  if (definition?.kind === EXTENSION) {
    await definition.deactivate?.();
  }
}

/** Every own key of `value`, symbols too. */
export function keysOf(value: object) {
  return [...Object.getOwnPropertyNames(value), ...Object.getOwnPropertySymbols(value)];
}

function isPlainObject(value: unknown) {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  // Not compared with `Object.prototype`: a module may be evaluated in another realm, which has its own
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/**
 * The extension's `exports`: the very value of the one `activate` that returned one, else the properties of the objects
 * they returned.
 * @param returns - What each entrypoint's `activate` returned.
 * @throws When several return a value and one is no plain object, or two have one key.
 */
export function publicApiOf(
  returns: {
    name: string;
    value: unknown;
  }[]
) {
  const given = returns.filter(({ value }) => value !== undefined);
  const [first] = given;
  if (first && given.length === 1) {
    return first.value;
  }

  const api = {};

  const owners: Map<string | symbol, string> = new Map();
  for (const { name, value } of given) {
    if (!isPlainObject(value)) {
      const names = given.map(one => one.name).join(", ");
      throw new Error(
        `The entrypoints ${names} each return a value, so each must be a plain object, which that of ${name} is not`
      );
    }

    const descriptors = Object.getOwnPropertyDescriptors(value);
    for (const key of keysOf(descriptors)) {
      const owner = owners.get(key);
      if (owner !== undefined) {
        throw new Error(`The entrypoints ${owner} and ${name} both export ${String(key)}`);
      }

      owners.set(key, name);
    }
    Object.defineProperties(api, descriptors);
  }
  return api;
}

/**
 * The built extension's `activate` and `deactivate` over every host entrypoint; one that throws is logged and does not
 * stop the others.
 */
export function createExtension({
  vscode,
  entrypoints,
  implicitDocs = {
    cssKeywords: false,
    htmlAttributes: false
  }
}: {
  vscode: Vscode;
  /** What is documented for the extension even without a `defineSymbolDocs` of its own. */
  implicitDocs?: PackOptions;
  entrypoints: {
    name: string;
    load: () => Promise<unknown>;
  }[];
}) {
  let started: Entrypoint[] = [];

  async function start({
    name,
    load,
    context
  }: {
    name: string;
    load: () => Promise<unknown>;
    context: ExtensionContext;
  }) {
    try {
      const definition = definitionOf({
        name,
        exported: await load()
      });
      started.push(definition);
      return {
        name,
        value: await activateEntrypoint({
          vscode,
          definition,
          context
        })
      };
    } catch (error) {
      console.error(`The entrypoint ${name} failed to activate`, error);
      return {
        name,
        value: undefined
      };
    }
  }

  return {
    async activate(context: ExtensionContext) {
      const returns = await Promise.all(
        entrypoints.map(({ name, load }) =>
          start({
            name,
            load,
            context
          })
        )
      );
      if (Object.values(implicitDocs).includes(true)) {
        try {
          startImplicitKeywords({
            vscode,
            context,
            started,
            wanted: implicitDocs
          });
        } catch (error) {
          console.error("The CSS keywords could not be documented", error);
        }
      }

      return publicApiOf(returns);
    },
    async deactivate() {
      // First, while everything the listeners use is still there
      await announceRealStop();
      const stopping = started;
      started = [];
      const outcomes = await Promise.allSettled(stopping.map(deactivateEntrypoint));
      for (const outcome of outcomes) {
        if (outcome.status === "rejected") {
          console.error("An entrypoint failed to deactivate", outcome.reason);
        }
      }
    }
  };
}
