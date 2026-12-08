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

/** @typedef {import("vscode").Webview} Webview */

/** The module as it is now, so it is the one the plan was noted in. */
function documentedIds() {
  return require("../../companions/manifest/documented-ids.cjs");
}

/**
 * Whether the webview's options let a link run `command`.
 * @param {{ webview: Webview, command: unknown }} parts
 */
function isAllowed({ webview, command }) {
  const allowed = webview.options?.enableCommandUris;
  return Array.isArray(allowed) ? allowed.includes(String(command)) : allowed === true;
}

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string} parts.swapMessage
 * @param {(line: string) => void} [parts.note]
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 */
function createCommandLinks({ vscode, swapMessage, note = () => {}, store = createStore() }) {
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
        const read = typeof link === "string" ? documentedIds().readLink(link) : undefined;
        const isRun =
          read !== undefined &&
          isAllowed({
            webview,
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
        if (!webview.options?.enableCommandUris) {
          return rewritten;
        }

        if (!heard.has(webview)) {
          heard.add(webview);
          // Not a generation's: the webview and its page outlive them
          webview.onDidReceiveMessage?.(message => follow(webview, message));
        }

        const content = [key, ...Object.values(idCommands).flat()].join(" ");
        return rewritten.replace(HEAD, head => `${head}\n<meta name="${swapMessage}" content="${content}">`);
      }
    }
  });

  return write;
}

module.exports = { createCommandLinks };
