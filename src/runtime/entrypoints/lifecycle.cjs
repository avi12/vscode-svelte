// @ts-check
// How an entrypoint starts and stops, the same in the development loader and in the built extension.
"use strict";

/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */
/** @typedef {import("vscode").ExtensionContext} ExtensionContext */
/** @typedef {typeof import("vscode")} Vscode */
/** @typedef {typeof import("../../entrypoint/define.ts").EntrypointKind} Kinds */

/** @satisfies {Kinds} */
const KIND = /** @type {const} */ ({
  EXTENSION: "extension",
  COMMAND: "command",
  WEBVIEW_VIEW_PROVIDER: "webviewViewProvider",
  CUSTOM_EDITOR_PROVIDER: "customEditorProvider"
});

/**
 * The definition an entrypoint module exports by default.
 * @param {{ name: string, exported: unknown }} parts
 * @returns {Entrypoint}
 */
function definitionOf({ name, exported }) {
  const definition = Object(exported).default;
  /** @type {Set<unknown>} */
  const kinds = new Set(Object.values(KIND));
  if (!kinds.has(Object(definition).kind)) {
    throw new Error(`The entrypoint ${name} must export by default what a define function of vscode-svelte returns`);
  }

  return definition;
}

/**
 * Activates an entrypoint.
 * @param {{ vscode: Vscode, definition: Entrypoint, context: ExtensionContext }} parts
 * @returns {Promise<unknown>} What its `activate` returned
 */
async function activateEntrypoint({ vscode, definition, context }) {
  switch (definition.kind) {
    case KIND.EXTENSION:
      return definition.activate(context);
    case KIND.COMMAND:
      context.subscriptions.push(
        vscode.commands.registerCommand(definition.command, definition.callback, definition.thisArg)
      );
      return undefined;
    case KIND.WEBVIEW_VIEW_PROVIDER:
      context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
          definition.viewId,
          definition.createProvider(context),
          definition.options
        )
      );
      return undefined;
    case KIND.CUSTOM_EDITOR_PROVIDER:
      context.subscriptions.push(
        vscode.window.registerCustomEditorProvider(
          definition.viewType,
          definition.createProvider(context),
          definition.options
        )
      );
      return undefined;
  }
}

/** @param {Entrypoint | undefined} definition */
async function deactivateEntrypoint(definition) {
  if (definition?.kind === KIND.EXTENSION) {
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
