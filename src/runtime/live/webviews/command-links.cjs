// @ts-check
// Under dev, a page's `command:` links that name the extension, as the docs write them, are to reach its companions.
// Links in the HTML are rewritten as it is written; those the page renders later are sent here at the click, so they
// name the companions of that moment. The page's shell says which: `vscode-svelte/page` reads it
"use strict";
const { describeError } = require("../../host/log.cjs");
const { createStore } = require("../../swap/kernel.cjs");

const HEAD = /<head(?:\s[^>]*)?>/iu;
/** What the swap message's key takes for a link sent to the host. */
const LINK_SUFFIX = "/link";
/** What makes the page send every command link, in a development page shell. */
const EVERY = "*";

/** @typedef {import("vscode").Webview} Webview */

/** The module as it is now, so it is the one the plan was noted in. */
function documentedIds() {
  return require("../../companions/manifest/documented-ids.cjs");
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

        Promise.resolve(vscode.commands.executeCommand(...documentedIds().rewriteArguments(read))).catch(error =>
          note(`Could not follow ${link}\n${describeError(error)}`)
        );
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

module.exports = { createCommandLinks };
