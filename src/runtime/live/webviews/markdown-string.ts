// VS Code's `MarkdownString` as host modules get it under dev: a `command:` link that names the extension reaches the
// companion that holds what it asks for when it is clicked, as `executeCommand` does

/**
 *
 */
import type { createLinkCommands } from "./webviews/command-links.ts";

export function createMarkdownString({
  base,
  links
}: {
  /** VS Code's class, which what this makes still is one of */
  base: new (...args: any[]) => any;
  links: ReturnType<typeof createLinkCommands>;
}) {
  function rewritten(text: unknown) {
    return typeof text === "string" ? links.rewrite(text) : text;
  }

  return class MarkdownString extends base {
    constructor(value?: unknown, ...rest: unknown[]) {
      super(rewritten(value), ...rest);
    }

    appendMarkdown(value: string) {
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

    /** What VS Code itself made counts too. */
    static override [Symbol.hasInstance](instance: unknown) {
      return this === MarkdownString
        ? instance instanceof base
        : Function.prototype[Symbol.hasInstance].call(this, instance);
    }
  };
}
