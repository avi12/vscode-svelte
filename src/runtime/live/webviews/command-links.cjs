// @ts-check
// Under dev, `command:` links that name the extension, as the docs write them, are to reach its companions. Links in a
// page's HTML are rewritten as it is written; those the page renders later are sent here at the click, so they name the
// companions of that moment. The page's shell says which: `vscode-svelte/page` reads it. A trusted `MarkdownString`
// stays shown over a change of the companions, so its links run a command of the runtime's, which resolves them then
"use strict";
const { describeError } = require("../../host/log.cjs");
const { createStore } = require("../../swap/kernel.cjs");

const HEAD = /<head(?:\s[^>]*)?>/iu;
/** What the swap message's key takes for a link sent to the host. */
const LINK_SUFFIX = "/link";
/** What makes the page send every command link, in a development page shell. */
const EVERY = "*";
/** What the runtime's command for a link adds to the extension's id, before the command it stands for. */
const ALIAS_MARK = "vscodeSvelteLink";

/** @typedef {import("vscode").Webview} Webview */

/** The module as it is now, so it is the one the plan was noted in. */
function documentedIds() {
  return require("../../companions/manifest/documented-ids.cjs");
}

/**
 * Runs what a link asks for, with the ids of the companions there are now.
 * @param {{ vscode: any, read: unknown[] }} parts  The command first, then its arguments
 */
function run({ vscode, read }) {
  return vscode.commands.executeCommand(...documentedIds().rewriteArguments(read));
}

/**
 * The commands a trusted string's links run in place of those that take the extension's id: one for each, so a string
 * that trusts only some commands trusts the links of those alone.
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {() => string | undefined} parts.ownId
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 */
function createLinkCommands({ vscode, ownId, store = createStore() }) {
  const registered = store.state({
    name: "linkCommands",
    create: () => /** @type {Map<string, import("vscode").Disposable>} */ (new Map())
  });
  const { follow } = store.escape({
    prefix: "linkCommands",
    functions: {
      /** @param {string} command @param {unknown[]} args */
      follow: (/** @type {string} */ command, /** @type {unknown[]} */ args) =>
        run({
          vscode,
          read: [command, ...args]
        })
    }
  });

  /** @param {string} command */
  function aliasOf(command) {
    const alias = `${ownId()}.${ALIAS_MARK}.${command}`;
    if (!registered.has(alias)) {
      registered.set(
        alias,
        vscode.commands.registerCommand(alias, (/** @type {unknown[]} */ ...args) => follow(command, args))
      );
    }

    return alias;
  }

  return {
    /** Markdown as VS Code is to be given it. @param {string} text */
    rewrite(text) {
      const { aliasLinks, rewriteLinks } = documentedIds();
      return ownId() === undefined
        ? rewriteLinks(text)
        : aliasLinks({
            text,
            aliasOf
          });
    },
    /** The commands a string trusts, with those that stand for them. @param {readonly string[]} commands */
    trusted(commands) {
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

/**
 * Whether the options the code set let a link run `command`.
 * @param {{ options: import("vscode").WebviewOptions | undefined, command: unknown }} parts
 */
function isAllowed({ options, command }) {
  const allowed = options?.enableCommandUris;
  return Array.isArray(allowed) ? allowed.includes(String(command)) : allowed === true;
}

/**
 * A `command:` link's command and arguments, read as VS Code reads them.
 * @param {string} link
 * @returns {[string, ...unknown[]]}
 */
function parseLink(link) {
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

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string} parts.swapMessage
 * @param {(line: string) => void} [parts.note]
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {(webview: Webview) => import("vscode").WebviewOptions | undefined} [parts.optionsOf]  Those the code set
 * @param {string} [parts.shell]  What only a development page shell's HTML holds
 */
function createCommandLinks(parts) {
  const { vscode, swapMessage, note = () => {}, store = createStore(), shell } = parts;
  const { optionsOf = (/** @type {Webview} */ webview) => webview.options } = parts;
  const key = `${swapMessage}${LINK_SUFFIX}`;
  const heard = store.state({
    name: "commandLinks",
    create: () => /** @type {WeakSet<Webview>} */ (new WeakSet())
  });

  const { follow, write } = store.escape({
    prefix: "commandLinks",
    functions: {
      /** @param {Webview} webview @param {any} message */
      follow(/** @type {Webview} */ webview, /** @type {any} */ message) {
        const link = message?.[key];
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
      /**
       * `html` as the webview is to be given it.
       * @param {Webview} webview
       * @param {string} html
       */
      write(/** @type {Webview} */ webview, /** @type {string} */ html) {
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

module.exports = {
  createCommandLinks,
  createLinkCommands
};
