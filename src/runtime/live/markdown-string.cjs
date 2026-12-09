// @ts-check
// VS Code's `MarkdownString` as host modules get it under dev: a `command:` link that names the extension reaches the
// companion that holds what it asks for when it is clicked, as `executeCommand` does
"use strict";

/**
 * @param {object} parts
 * @param {new (...args: any[]) => any} parts.base  VS Code's class, which what this makes still is one of
 * @param {ReturnType<typeof import("./webviews/command-links.cjs").createLinkCommands>} parts.links
 * @returns {new (...args: any[]) => any}
 */
function createMarkdownString({ base, links }) {
  /** @param {unknown} text */
  function rewritten(text) {
    return typeof text === "string" ? links.rewrite(text) : text;
  }

  return class MarkdownString extends base {
    /**
     * @param {unknown} [value]
     * @param {...unknown} rest
     */
    constructor(value, ...rest) {
      super(rewritten(value), ...rest);
    }

    /** @param {string} value */
    appendMarkdown(value) {
      return super.appendMarkdown(rewritten(value));
    }

    get value() {
      return super.value;
    }

    set value(value) {
      super.value = rewritten(value);
    }

    get isTrusted() {
      const trust = super.isTrusted;
      return Array.isArray(trust?.enabledCommands)
        ? {
            ...trust,
            enabledCommands: links.trusted(trust.enabledCommands)
          }
        : trust;
    }

    set isTrusted(trust) {
      super.isTrusted = trust;
    }

    /** What VS Code itself made counts too. @override @param {unknown} instance */
    static [Symbol.hasInstance](instance) {
      return this === MarkdownString
        ? instance instanceof base
        : Function.prototype[Symbol.hasInstance].call(this, instance);
    }
  };
}

module.exports = { createMarkdownString };
