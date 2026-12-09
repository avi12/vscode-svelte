// VS Code's `MarkdownString` as host modules get it under dev: a `command:` link that names the extension reaches the
// companion that holds what it asks for when it is clicked, as `executeCommand` does

import { isTypedAs } from "#runtime/swap/stand-in-type.ts";

import type { createLinkCommands } from "./command-links.ts";

/** What this overrides of VS Code's class. */
interface MarkdownBase {
  appendMarkdown(value: string): unknown;
  get value(): string;
  set value(value: string);
  get isTrusted(): Trust;
  set isTrusted(trust: Trust);
}

type Trust = boolean | { readonly enabledCommands: readonly string[] } | undefined;

/** VS Code's class, as the module has it. */
export type MarkdownClass = new (value?: string, supportThemeIcons?: boolean) => object;

/** The same class as this extends it. */
type ExtendedClass = new (value?: string, ...rest: unknown[]) => MarkdownBase;

/** Makes the `MarkdownString` host modules get. */
export function createMarkdownString({
  base,
  links
}: {
  /** VS Code's class, which what this makes still is one of */
  base: MarkdownClass;
  links: ReturnType<typeof createLinkCommands>;
}) {
  function rewritten<Text>(text: Text) {
    return typeof text === "string" ? links.rewrite(text) : text;
  }

  // VS Code declares these as fields, which a subclass cannot override in the types
  if (!isTypedAs<ExtendedClass>(base)) {
    throw new TypeError("No class to extend");
  }

  return class MarkdownString extends base {
    constructor(value?: string, ...rest: unknown[]) {
      super(rewritten(value), ...rest);
    }

    override appendMarkdown(value: string) {
      return super.appendMarkdown(rewritten(value));
    }

    override get value() {
      return super.value;
    }

    override set value(value) {
      super.value = rewritten(value);
    }

    override get isTrusted() {
      const trust = super.isTrusted;
      return typeof trust === "object" && Array.isArray(trust.enabledCommands)
        ? {
            ...trust,
            enabledCommands: links.trusted(trust.enabledCommands)
          }
        : trust;
    }

    override set isTrusted(trust) {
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
