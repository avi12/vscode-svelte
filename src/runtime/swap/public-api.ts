// The `exports` VS Code and other extensions hold of the extension under the loader. VS Code takes what `activate`
// returns once, so they get a stand-in that forwards to what the newest generation returned, and the `exports` getter
// answers what it returns now

import { describeError } from "#runtime/host/log.ts";

import { redirectExports } from "./exports-getter.ts";
import { createForwarder, isForwardable, isPlainData } from "./forwarder.ts";

/** The contribution by which Markdown asks an extension's `exports` for `extendMarkdownIt`. */
const MARKDOWN_PLUGINS = "markdown.markdownItPlugins";
const EXTEND_MARKDOWN = "extendMarkdownIt";
const RELOAD_MARKDOWN = "markdown.api.reloadPlugins";
/** Whether the sources contribute it now: under dev the installed manifest, and so the description, always do. */
const CONTRIBUTES_MARKDOWN = Symbol.for("vscode-svelte.contributes-markdown");

/** What outlives every session. */
export interface ApiSlot {
  /** What the running generations export. */
  current?: unknown;
  /** What the loader's `activate` returned. */
  api?: unknown;
  /** Whether `current` changed since Markdown last asked. */
  isStale?: boolean;
  /** The stand-ins handed out. */
  forwarders?: {
    object?: any;
    function?: any;
  };
  /** Whether `exports` reads what runs now. */
  isRedirected?: boolean;
}

function contributesMarkdown(context: unknown) {
  const description = Object(context).extension?.packageJSON;
  return description?.[CONTRIBUTES_MARKDOWN] ?? Boolean(description?.contributes?.[MARKDOWN_PLUGINS]);
}

/**
 * Notes on `description` whether `contributes`, the sources', name the Markdown contribution, and keeps it in what
 * VS Code reads, so that adding or removing it is no more than a refresh of the preview.
 */
export function adoptMarkdown({
  description,
  contributes
}: {
  description: Record<PropertyKey, any>;
  contributes: Record<string, unknown>;
}) {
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

/** Has the Markdown preview ask for `extendMarkdownIt` again. */
export function reloadMarkdown({ vscode, log }: { vscode: any; log: (message: string) => void }) {
  // Not awaited: it may wait for this extension, and a swap must not wait for it
  Promise.resolve(vscode.commands.executeCommand(RELOAD_MARKDOWN)).catch(error =>
    log(`Could not refresh the Markdown preview\n${describeError(error)}`)
  );
}

/** The `extendMarkdownIt` of an extension that returns none. */
function keepParser(parser: unknown) {
  return parser;
}

/** What `exports` the stand-in stands for: none yet is an object still to come. */
function standFor(slot: ApiSlot) {
  return slot.current === undefined ? {} : slot.current;
}

/** The forwarders of a slot, one per kind, as whether one can be called is fixed when it is made. */
function forwarderFor({ slot, context }: { slot: ApiSlot; context: unknown }) {
  const kind = typeof standFor(slot) === "function" ? "function" : "object";
  slot.forwarders ??= {};
  return (slot.forwarders[kind] ??= createForwarder({
    read: () => standFor(slot),
    isKept: key => key === EXTEND_MARKDOWN && !(key in Object(slot.current) && contributesMarkdown(context))
  }));
}

/**
 * What another extension's next read of `exports` gets. Plain data is itself, so that it can be cloned; whatever holds
 * code is a stand-in that follows later swaps.
 */
function latestExports({ slot, context }: { slot: ApiSlot; context: unknown }) {
  const current = standFor(slot);
  if (!isForwardable(current)) {
    return current;
  }

  const isData =
    isPlainData(current) &&
    keepsParser({
      value: current,
      context
    });
  return isData
    ? current
    : forwarderFor({
        slot,
        context
      });
}

/**
 * Whether Markdown, which asks every extension that contributes to it, finds an `extendMarkdownIt` on the data itself.
 * It is not enumerable, so it is no part of what is read or cloned.
 */
function keepsParser({ value, context }: { value: any; context: unknown }) {
  const isAsked = Boolean(Object(context).extension?.packageJSON?.contributes?.[MARKDOWN_PLUGINS]);
  const isAnswered = !isAsked || EXTEND_MARKDOWN in value;
  if (isAnswered) {
    return true;
  }

  const isExtensible = Object.isExtensible(value);
  if (isExtensible) {
    Object.defineProperty(value, EXTEND_MARKDOWN, {
      value: keepParser,
      configurable: true
    });
  }

  return isExtensible;
}

/** Has `exports` of this extension, which VS Code took once from `activate`, read what runs now. */
function redirect({
  slot,
  context,
  extensions
}: {
  slot: ApiSlot;
  context: unknown;
  /** VS Code's own `extensions` */
  extensions?: any;
}) {
  const id = Object(context).extension?.id;
  if (typeof id !== "string") {
    return;
  }

  function read(held: unknown) {
    return held === slot.api
      ? latestExports({
          slot,
          context
        })
      : held;
  }
  const outcomes = [Object(context).extension, extensions?.getExtension?.(id)].map(extension =>
    redirectExports({
      extension,
      id,
      read
    })
  );
  slot.isRedirected = outcomes.includes(true);
}

/** What the loader's `activate` returns: VS Code takes it once, so later reads are redirected. */
export function handOut({
  slot,
  context,
  log,
  extensions
}: {
  slot: ApiSlot;
  context: unknown;
  log: (message: string) => void;
  extensions?: any;
}): any {
  const isFirst = !("api" in slot);
  const current = standFor(slot);
  if (isFirst) {
    slot.isStale = false;
    slot.api = isForwardable(current)
      ? forwarderFor({
          slot,
          context
        })
      : current;
  }

  redirect({
    slot,
    context,
    extensions
  });

  // A primitive is a copy, and whether the stand-in can be called is fixed when it is made
  const isOutdated = isForwardable(slot.api)
    ? !isForwardable(current) || (typeof slot.api === "function") !== (typeof current === "function")
    : slot.api !== current;
  const isStuck = isOutdated && !slot.isRedirected;
  if (isStuck) {
    log("The extension now exports a value of another kind; other extensions see it after a window reload");
  }

  return slot.api;
}

/** Has the Markdown preview call the new `extendMarkdownIt`, after a change of the handed out `exports`. */
export function refreshMarkdown({
  slot,
  context,
  vscode,
  log,
  extensions
}: {
  slot: ApiSlot;
  context: unknown;
  vscode: any;
  log: (message: string) => void;
  extensions?: any;
}) {
  // Before `activate` returned, Markdown has not asked yet
  const isUnchanged = !("api" in slot) || !slot.isStale;
  if (isUnchanged) {
    return;
  }

  slot.isStale = false;
  handOut({
    slot,
    context,
    log,
    extensions
  });

  if (!contributesMarkdown(context)) {
    return;
  }

  reloadMarkdown({
    vscode,
    log
  });
}
