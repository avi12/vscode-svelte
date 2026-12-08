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
  return Boolean(Object(context).extension?.packageJSON?.contributes?.[MARKDOWN_PLUGINS]);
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
 * @param {Record<string, unknown>} parts.fallbacks What it answers while `current` has no such property.
 */
function createForwarder({ slot, fallbacks }) {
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
      const isFallback = !(key in owner) && Object.hasOwn(fallbacks, key);
      const value = isFallback ? fallbacks[String(key)] : owner[key];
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
  if (isFirst) {
    slot.isStale = false;
    slot.api = isForwardable(slot.current)
      ? createForwarder({
          slot,
          fallbacks: contributesMarkdown(context) ? { [EXTEND_MARKDOWN]: keepParser } : {}
        })
      : slot.current;
    return slot.api;
  }

  // A primitive is a copy, and whether the stand-in can be called is fixed when it is made
  const isOutdated = isForwardable(slot.api)
    ? !isForwardable(slot.current) || (typeof slot.api === "function") !== (typeof slot.current === "function")
    : slot.api !== slot.current;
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

  // Not awaited: it may wait for this extension, and a swap must not wait for it
  Promise.resolve(vscode.commands.executeCommand(RELOAD_MARKDOWN)).catch(error =>
    log(`Could not refresh the Markdown preview\n${describeError(error)}`)
  );
}

module.exports = {
  handOut,
  refreshMarkdown
};
