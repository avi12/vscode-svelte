// Under dev, `command:` links that name the extension, as the docs write them, are to reach its companions. Links in a
// page's HTML are rewritten as it is written; those the page renders later are sent here at the click, so they name the
// companions of that moment. The page's shell says which: `vscode-svelte/page` reads it. A trusted `MarkdownString`
// stays shown over a change of the companions, so its links run a command of the runtime's, which resolves them then

import type { Disposable, Webview, WebviewOptions } from "vscode";

import type * as documentedIdsTypes from "#runtime/companions/manifest/documented-ids.ts";
import { describeError } from "#runtime/host/log.ts";
import type { VscodeModule } from "#runtime/live-api.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    linkCommands: Map<string, Disposable>;
    commandLinks: WeakSet<Webview>;
  }
}

const HEAD = /<head(?:\s[^>]*)?>/iu;
/** What the swap message's key takes for a link sent to the host. */
const LINK_SUFFIX = "/link";
/** What makes the page send every command link, in a development page shell. */
const EVERY = "*";
/** What the runtime's command for a link adds to the extension's id, before the command it stands for. */
const ALIAS_MARK = "vscodeSvelteLink";

type CommandsHost = Pick<VscodeModule, "commands">;

function documentedIdsModule() {
  const loaded: typeof documentedIdsTypes = require("#runtime/companions/manifest/documented-ids.ts");
  return loaded;
}

/** The module as it is now, so it is the one the plan was noted in. */
function documentedIds() {
  return documentedIdsModule();
}

/**
 * Runs what a link asks for, with the ids of the companions there are now.
 * @param parts - The command first, then its arguments
 */
function run({ vscode, read }: { vscode: CommandsHost; read: unknown[] }) {
  return vscode.commands?.executeCommand?.(...documentedIds().rewriteArguments(read));
}

/**
 * The commands a trusted string's links run in place of those that take the extension's id: one for each, so a string
 * that trusts only some commands trusts the links of those alone.
 */
export function createLinkCommands({
  vscode,
  ownId,
  store = createStore()
}: {
  vscode: CommandsHost;
  ownId: () => string | undefined;
  store?: Store;
}) {
  const registered = store.state({
    name: "linkCommands",
    create: () => new Map<string, Disposable>()
  });
  const { follow } = store.escape({
    prefix: "linkCommands",
    functions: {
      follow: (command: string, args: unknown[]) =>
        run({
          vscode,
          read: [command, ...args]
        })
    }
  });

  function aliasOf(command: string) {
    const alias = `${ownId()}.${ALIAS_MARK}.${command}`;
    if (!registered.has(alias)) {
      const registration = vscode.commands?.registerCommand?.(alias, (...args: unknown[]) => follow(command, args));
      if (registration) {
        registered.set(alias, registration);
      }
    }

    return alias;
  }

  return {
    /** Markdown as VS Code is to be given it. */
    rewrite(text: string) {
      const { aliasLinks, rewriteLinks } = documentedIds();
      return ownId() === undefined
        ? rewriteLinks(text)
        : aliasLinks({
            text,
            aliasOf
          });
    },
    /** The commands a string trusts, with those that stand for them. */
    trusted(commands: readonly string[]) {
      const taking = Object.values(documentedIds().ID_COMMANDS).flat();
      const aliases = ownId() === undefined ? [] : commands.filter(command => taking.includes(command)).map(aliasOf);
      return [...commands, ...aliases];
    },
    dispose() {
      for (const disposable of registered.values()) {
        disposable.dispose();
      }

      registered.clear();
    }
  };
}

/** Whether the options the code set let a link run `command`. */
function isAllowed({ options, command }: { options: WebviewOptions | undefined; command: unknown }) {
  const allowed = options?.enableCommandUris;
  return Array.isArray(allowed) ? allowed.includes(String(command)) : allowed === true;
}

/** A `command:` link's command and arguments, read as VS Code reads them. */
function parseLink(link: string) {
  const [command = "", ...query] = link.slice("command:".length).split("?");
  const text = query.join("?");
  for (const read of [() => JSON.parse(decodeURIComponent(text)), () => JSON.parse(text)]) {
    try {
      const parsed = read();
      return [command, ...(Array.isArray(parsed) ? parsed : [parsed])];
    } catch {
      // Not JSON this way
    }
  }
  return [command];
}

/** Routes the command links of a page through the host. */
export function createCommandLinks(parts: {
  vscode: CommandsHost;
  swapMessage: string;
  note?: ((line: string) => void) | undefined;
  store?: Store;
  /** Those the code set */
  optionsOf?: (webview: Webview) => WebviewOptions | undefined;
  /** What only a development page shell's HTML holds */
  shell?: string;
}) {
  const { vscode, swapMessage, note = () => {}, store = createStore(), shell } = parts;
  const { optionsOf = (webview: Webview) => webview.options } = parts;
  const key = `${swapMessage}${LINK_SUFFIX}`;
  const heard = store.state({
    name: "commandLinks",
    create: () => new WeakSet<Webview>()
  });

  const { follow, write } = store.escape({
    prefix: "commandLinks",
    functions: {
      follow(webview: Webview, message: unknown) {
        const link = isObject(message) ? message[key] : undefined;
        if (typeof link !== "string") {
          return;
        }

        const read = documentedIds().readLink(link) ?? parseLink(link);
        const isRun = isAllowed({
          options: optionsOf(webview),
          command: read[0]
        });
        if (!isRun) {
          return;
        }

        Promise.resolve(
          run({
            vscode,
            read
          })
        ).catch(error => note(`Could not follow ${link}\n${describeError(error)}`));
      },
      /** `html` as the webview is to be given it. */
      write(webview: Webview, html: string) {
        const { ID_COMMANDS: idCommands, rewriteLinks } = documentedIds();
        const rewritten = rewriteLinks(html);
        const isShell = shell !== undefined && rewritten.includes(shell);
        const isUnrouted = !isShell && !optionsOf(webview)?.enableCommandUris;
        if (isUnrouted) {
          return rewritten;
        }

        if (!heard.has(webview)) {
          heard.add(webview);
          // Not a generation's: the webview and its page outlive them
          webview.onDidReceiveMessage?.(message => follow(webview, message));
        }

        const content = [key, ...(isShell ? [EVERY] : Object.values(idCommands).flat())].join(" ");
        return rewritten.replace(HEAD, head => `${head}\n<meta name="${swapMessage}" content="${content}">`);
      }
    }
  });

  return write;
}
