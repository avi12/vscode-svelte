// @ts-check
// How an entrypoint starts and stops, the same in the development loader and in the built extension.
"use strict";
const { register, REGISTRATIONS } = require("./registrations.cjs");

/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */
/** @typedef {import("vscode").ExtensionContext} ExtensionContext */
/** @typedef {typeof import("vscode")} Vscode */
/** @typedef {typeof import("../../entrypoint/define.ts").EntrypointKind} Kinds */

/** The one kind that registers nothing itself. @satisfies {Kinds["EXTENSION"]} */
const EXTENSION = "extension";

/**
 * The definition an entrypoint module exports by default.
 * @param {{ name: string, exported: unknown }} parts
 * @returns {Entrypoint}
 */
function definitionOf({ name, exported }) {
  const definition = Object(exported).default;
  /** @type {Set<unknown>} */
  const kinds = new Set([EXTENSION, ...Object.keys(REGISTRATIONS)]);
  if (!kinds.has(Object(definition).kind)) {
    throw new Error(`The entrypoint ${name} must export by default what a define function of vscode-svelte returns`);
  }

  return definition;
}

/**
 * Activates an entrypoint.
 * @param {object} parts
 * @param {Vscode} parts.vscode
 * @param {Entrypoint} parts.definition
 * @param {ExtensionContext} parts.context
 * @param {import("./registrations.cjs").FetchAs} [parts.fetchAs] The relay's `fetch`, in `dev`.
 * @returns {Promise<unknown>} What its `activate` returned
 */
async function activateEntrypoint({ vscode, definition, context, fetchAs }) {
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

/** @param {Entrypoint | undefined} definition */
async function deactivateEntrypoint(definition) {
  if (definition?.kind === EXTENSION) {
    await definition.deactivate?.();
  }
}

/** Every own key of `value`, symbols too. @param {object} value */
function keysOf(value) {
  return [...Object.getOwnPropertyNames(value), ...Object.getOwnPropertySymbols(value)];
}

/** @param {unknown} value */
function isPlainObject(value) {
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
 * @param {{ name: string, value: unknown }[]} returns What each entrypoint's `activate` returned.
 * @returns {unknown}
 * @throws When several return a value and one is no plain object, or two have one key.
 */
function publicApiOf(returns) {
  const given = returns.filter(({ value }) => value !== undefined);
  const [first] = given;
  if (first && given.length === 1) {
    return first.value;
  }

  const api = {};
  /** @type {Map<string | symbol, string>} */
  const owners = new Map();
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
 * @param {object} parts
 * @param {Vscode} parts.vscode
 * @param {{ name: string, load: () => Promise<unknown> }[]} parts.entrypoints
 */
function createExtension({ vscode, entrypoints }) {
  /** @type {Entrypoint[]} */
  let started = [];

  /**
   * @param {{ name: string, load: () => Promise<unknown>, context: ExtensionContext }} parts
   * @returns {Promise<{ name: string, value: unknown }>}
   */
  async function start({ name, load, context }) {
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
    /** @param {ExtensionContext} context */
    async activate(context) {
      const returns = await Promise.all(
        entrypoints.map(({ name, load }) =>
          start({
            name,
            load,
            context
          })
        )
      );
      return publicApiOf(returns);
    },
    async deactivate() {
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

module.exports = {
  definitionOf,
  activateEntrypoint,
  deactivateEntrypoint,
  publicApiOf,
  keysOf,
  createExtension
};
