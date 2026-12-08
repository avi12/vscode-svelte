// @ts-check
// VS Code's `MarkdownString` as host modules get it under dev: a `command:` link that names the extension is given the
// companion that holds what it asks for, as `executeCommand` does
"use strict";

/** @param {unknown} text */
function rewritten(text) {
  return typeof text === "string" ? require("../companions/manifest/documented-ids.cjs").rewriteLinks(text) : text;
}

/**
 * @param {new (...args: any[]) => any} base  VS Code's class, which what this makes still is one of
 * @returns {new (...args: any[]) => any}
 */
function createMarkdownString(base) {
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

    /** What VS Code itself made counts too. @override @param {unknown} instance */
    static [Symbol.hasInstance](instance) {
      return this === MarkdownString
        ? instance instanceof base
        : Function.prototype[Symbol.hasInstance].call(this, instance);
    }
  };
}

module.exports = { createMarkdownString };
