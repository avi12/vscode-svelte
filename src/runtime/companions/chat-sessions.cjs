// @ts-check
// VS Code reads `contributes.chatSessions` off an extension's manifest as it adds the extension, and takes the proposal
// it needs only for the ids the window was started with. It opens a session of any type a content provider is registered
// for, though, contributed or not: so each type added since the window loaded gets a status bar item that opens one
"use strict";

/** What the window loaded and what stands in for the rest, on the description, which outlives every session. */
const STAND_INS = Symbol.for("vscode-svelte.chat-session-stand-ins");

/** @typedef {{ type: string, displayName?: string }} ChatSession */
/** @typedef {{ loaded: Set<string>, items: Map<string, import("vscode").StatusBarItem> }} StandIns */

/** @param {unknown} contributes @returns {ChatSession[]} */
function sessionsOf(contributes) {
  const sessions = Object(contributes).chatSessions;
  return Array.isArray(sessions) ? sessions.filter(session => typeof session?.type === "string") : [];
}

/**
 * Notes the types the window loaded with. Call it before the description takes the sources' contributions.
 * @param {Record<PropertyKey, any>} description
 * @returns {StandIns | undefined} Nothing of a description VS Code no longer lets change
 */
function loadedSessions(description) {
  const isNew = !description[STAND_INS] && Object.isExtensible(description);
  if (isNew) {
    // Not enumerable: no part of the manifest others read
    Object.defineProperty(description, STAND_INS, {
      value: {
        loaded: new Set(sessionsOf(description["contributes"]).map(({ type }) => type)),
        items: new Map()
      }
    });
  }

  return description[STAND_INS];
}

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {StandIns} parts.standIns
 * @param {unknown} parts.contributes  The sources'
 */
function standInForSessions({ vscode, standIns: { loaded, items }, contributes }) {
  const added = sessionsOf(contributes).filter(({ type }) => !loaded.has(type));
  for (const [type, item] of items) {
    if (!added.some(session => session.type === type)) {
      item.dispose();
      items.delete(type);
    }
  }

  for (const { type, displayName = type } of added) {
    const item = items.get(type) ?? vscode.window.createStatusBarItem();
    items.set(type, item);
    item.text = `$(comment-discussion) New ${displayName} session`;
    item.command = {
      title: item.text,
      command: "vscode.open",
      arguments: [
        vscode.Uri.from({
          scheme: type,
          path: `/untitled-${globalThis.crypto.randomUUID()}`
        })
      ]
    };
    item.show();
  }
}

module.exports = {
  loadedSessions,
  standInForSessions
};
