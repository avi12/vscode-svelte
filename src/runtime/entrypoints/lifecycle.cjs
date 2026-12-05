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

/**
 * The properties of what an `activate` returned, which join the extension's `exports`.
 * @param {unknown} returned
 * @returns {Record<string, unknown>}
 */
function exportsOf(returned) {
  return typeof returned === "object" && returned !== null ? { ...returned } : {};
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
   * @returns {Promise<Record<string, unknown>>}
   */
  async function start({ name, load, context }) {
    try {
      const definition = definitionOf({
        name,
        exported: await load()
      });
      started.push(definition);
      return exportsOf(
        await activateEntrypoint({
          vscode,
          definition,
          context
        })
      );
    } catch (error) {
      console.error(`The entrypoint ${name} failed to activate`, error);
      return {};
    }
  }

  return {
    /** @param {ExtensionContext} context */
    async activate(context) {
      const exported = await Promise.all(
        entrypoints.map(({ name, load }) =>
          start({
            name,
            load,
            context
          })
        )
      );
      return Object.assign({}, ...exported);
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
  exportsOf,
  createExtension
};
