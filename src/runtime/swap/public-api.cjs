// @ts-check
// The `exports` VS Code and other extensions hold of the extension under the loader. VS Code takes what `activate`
// returns once, so they get a stand-in that forwards to what the newest generation returned
"use strict";
const { keysOf } = require("../entrypoints/lifecycle.cjs");
const { describeError } = require("../host/log.cjs");

/** The contribution by which Markdown asks an extension's `exports` for `extendMarkdownIt`. */
const MARKDOWN_PLUGINS = "markdown.markdownItPlugins";
const EXTEND_MARKDOWN = "extendMarkdownIt";
const RELOAD_MARKDOWN = "markdown.api.reloadPlugins";
/** Whether the sources contribute it now: under dev the installed manifest, and so the description, always do. */
const CONTRIBUTES_MARKDOWN = Symbol.for("vscode-svelte.contributes-markdown");

/**
 * What outlives every session.
 * @typedef {object} ApiSlot
 * @property {unknown} [current] What the running generations export.
 * @property {unknown} [api] What the loader's `activate` returned.
 * @property {boolean} [isStale] Whether `current` changed since Markdown last asked.
 */

/** @param {unknown} value @returns {value is object} */
function isForwardable(value) {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

/** @param {unknown} context */
function contributesMarkdown(context) {
  const description = Object(context).extension?.packageJSON;
  return description?.[CONTRIBUTES_MARKDOWN] ?? Boolean(description?.contributes?.[MARKDOWN_PLUGINS]);
}

/**
 * Notes on `description` whether `contributes`, the sources', name the Markdown contribution, and keeps it in what
 * VS Code reads, so that adding or removing it is no more than a refresh of the preview.
 * @param {{ description: Record<PropertyKey, any>, contributes: Record<string, unknown> }} parts
 */
function adoptMarkdown({ description, contributes }) {
  const before = description[CONTRIBUTES_MARKDOWN];
  const isContributed = Boolean(contributes[MARKDOWN_PLUGINS]);
  // Not enumerable: no part of the manifest others read
  Object.defineProperty(description, CONTRIBUTES_MARKDOWN, {
    value: isContributed,
    configurable: true
  });
  return {
    contributes: {
      ...contributes,
      [MARKDOWN_PLUGINS]: true
    },
    isToggled: before !== undefined && before !== isContributed
  };
}

/** Has the Markdown preview ask for `extendMarkdownIt` again. @param {{ vscode: any, log: (message: string) => void }} parts */
function reloadMarkdown({ vscode, log }) {
  // Not awaited: it may wait for this extension, and a swap must not wait for it
  Promise.resolve(vscode.commands.executeCommand(RELOAD_MARKDOWN)).catch(error =>
    log(`Could not refresh the Markdown preview\n${describeError(error)}`)
  );
}

/** The `extendMarkdownIt` of an extension that returns none. @param {unknown} parser */
function keepParser(parser) {
  return parser;
}

/** A target that can be called and constructed, with no property a forwarding proxy would have to report. */
function callable() {}

/**
 * An object, or a function if the first `exports` were one, that reads whatever `slot.current` is now.
 * @param {object} parts
 * @param {ApiSlot} parts.slot
 * @param {unknown} parts.context
 */
function createForwarder({ slot, context }) {
  /** @type {WeakMap<object, WeakMap<Function, Function>>} */
  const methods = new WeakMap();

  /** @returns {any} */
  function current() {
    return isForwardable(slot.current) ? slot.current : {};
  }

  /**
   * `method` with `owner` as its `this` where it is called on the stand-in, which has no private fields.
   * @param {{ method: Function, owner: object }} parts
   */
  function methodOf({ method, owner }) {
    const known = methods.get(owner) ?? new WeakMap();
    methods.set(owner, known);
    const bound =
      known.get(method) ??
      new Proxy(method, {
        apply: (target, ...[self, args]) => target.apply(self === forwarder ? owner : self, args)
      });
    known.set(method, bound);
    return bound;
  }

  /** @type {any} */
  const forwarder = new Proxy(typeof slot.current === "function" ? callable.bind(null) : {}, {
    get(_, key) {
      const owner = current();
      // Markdown asks every extension under dev, so one whose sources do not contribute keeps the parser
      const isKept = key === EXTEND_MARKDOWN && !(key in owner && contributesMarkdown(context));
      const value = isKept ? keepParser : owner[key];
      return typeof value === "function"
        ? methodOf({
            method: value,
            owner
          })
        : value;
    },
    set(_, ...[key, value]) {
      current()[key] = value;
      return true;
    },
    has: (_, key) => key in current(),
    deleteProperty: (_, key) => delete current()[key],
    defineProperty(_, ...[key, descriptor]) {
      Object.defineProperty(current(), key, descriptor);
      return true;
    },
    ownKeys: () => keysOf(current()),
    getOwnPropertyDescriptor(_, key) {
      const descriptor = Object.getOwnPropertyDescriptor(current(), key);
      // The target has no such property, so it may not be reported as a fixed one
      return (
        descriptor && {
          ...descriptor,
          configurable: true
        }
      );
    },
    getPrototypeOf: () => Object.getPrototypeOf(current()),
    preventExtensions: () => false,
    apply: (_, ...[self, args]) => current().apply(self, args),
    construct: (_, args) => new (current())(...args)
  });
  return forwarder;
}

/** What `exports` the stand-in stands for: none yet is an object still to come. @param {ApiSlot} slot */
function standFor(slot) {
  return slot.current === undefined ? {} : slot.current;
}

/**
 * What the loader's `activate` returns: decided once, as VS Code takes it once.
 * @param {object} parts
 * @param {ApiSlot} parts.slot
 * @param {unknown} parts.context
 * @param {(message: string) => void} parts.log
 * @returns {any}
 */
function handOut({ slot, context, log }) {
  const isFirst = !("api" in slot);
  const current = standFor(slot);
  if (isFirst) {
    slot.isStale = false;
    slot.api = isForwardable(current)
      ? createForwarder({
          slot,
          context
        })
      : current;
    return slot.api;
  }

  // A primitive is a copy, and whether the stand-in can be called is fixed when it is made
  const isOutdated = isForwardable(slot.api)
    ? !isForwardable(current) || (typeof slot.api === "function") !== (typeof current === "function")
    : slot.api !== current;
  if (isOutdated) {
    log("The extension now exports a value of another kind; other extensions see it after a window reload");
  }

  return slot.api;
}

/**
 * Has the Markdown preview call the new `extendMarkdownIt`, after a change of the handed out `exports`.
 * @param {object} parts
 * @param {ApiSlot} parts.slot
 * @param {unknown} parts.context
 * @param {any} parts.vscode
 * @param {(message: string) => void} parts.log
 */
function refreshMarkdown({ slot, context, vscode, log }) {
  // Before `activate` returned, Markdown has not asked yet
  const isUnchanged = !("api" in slot) || !slot.isStale;
  if (isUnchanged) {
    return;
  }

  slot.isStale = false;
  handOut({
    slot,
    context,
    log
  });

  if (!contributesMarkdown(context)) {
    return;
  }

  reloadMarkdown({
    vscode,
    log
  });
}

module.exports = {
  adoptMarkdown,
  reloadMarkdown,
  handOut,
  refreshMarkdown
};
