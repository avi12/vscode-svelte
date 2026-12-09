// @ts-check
// VS Code reads `contributes.chatSessions` off an extension's manifest as it adds the extension, and takes the proposal
// it needs only for the ids the window was started with (`argv.json`), or of a built-in extension. A window started
// with the extension's id loads the contributions from its installed manifest, which holds them: nothing carries them
// then, and the loader lists no carrier. Otherwise a dev companion that carries them is written as a built-in one, so it
// registers the type live; VS Code drops a built-in extension that no system extension matches as a window loads, so
// the loader adds the carrier again once it runs, and the probe checks that it kept the proposals.
// Where it did not (or cannot be seen), a content provider still opens a session of any type, contributed or not, so
// each type added since the window loaded gets a status bar item that opens one until the probe passes
"use strict";
const { declaresGated } = require("./gated.cjs");
const { probeProposals, proposalsOf } = require("./proposals-probe.cjs");

/** What the window loaded and what stands in for the rest, on the description, which outlives every session. */
const STAND_INS = Symbol.for("vscode-svelte.chat-session-stand-ins");

/** @typedef {{ type: string, displayName?: string }} ChatSession */
/**
 * @typedef {object} StandIns
 * @property {Set<string>} loaded  The types the window loaded with
 * @property {boolean} isLoadedEnabled  Whether the window loaded the gated contributions off the installed manifest
 *   with their proposals enabled, so the manifest registers them and no carrier may
 * @property {Map<string, import("vscode").StatusBarItem>} items  The stand-ins shown
 * @property {Set<string>} carried  The types a built-in companion carries, which need none
 * @property {number} generation  Counts the looks, so that an older probe's answer is dropped
 * @property {Promise<void>} pending  The last look's probe, settled once it is answered
 * @property {Record<PropertyKey, any>} description  The extension's, which names the proposals the source declares
 */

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
        // VS Code clears the proposals of an extension it does not enable them for, so they survive only where they
        // were enabled
        isLoadedEnabled: declaresGated(description["contributes"]) && proposalsOf(description).length > 0,
        items: new Map(),
        carried: new Set(),
        generation: 0,
        pending: Promise.resolve(),
        description
      }
    });
  }

  return description[STAND_INS];
}

/** @param {{ vscode: any, items: Map<string, any>, type: string, displayName?: string | undefined }} parts */
function showStandIn({ vscode, items, type, displayName = type }) {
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

/** @param {{ items: Map<string, any>, type: string }} parts */
function removeStandIn({ items, type }) {
  items.get(type)?.dispose();
  items.delete(type);
}

/**
 * Shows a stand-in for each type added since the window loaded, then has the probe look for the companion that carries
 * it: one that kept its proposals registers the type itself, so its stand-in goes.
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {StandIns} parts.standIns
 * @param {unknown} parts.contributes  The sources'
 * @param {number} [parts.waitMilliseconds]  How long the probe waits for a companion
 */
function standInForSessions({ vscode, standIns, contributes, waitMilliseconds }) {
  const { loaded, items, carried } = standIns;
  const added = sessionsOf(contributes).filter(({ type }) => !loaded.has(type));
  const generation = ++standIns.generation;
  for (const type of [...items.keys(), ...carried]) {
    if (!added.some(session => session.type === type)) {
      removeStandIn({
        items,
        type
      });
      carried.delete(type);
    }
  }

  for (const { type, displayName } of added) {
    if (!carried.has(type)) {
      showStandIn({
        vscode,
        items,
        type,
        displayName
      });
    }
  }

  if (added.length > 0) {
    // A probe that fails leaves the stand-ins, which are what shows until a companion proves itself
    standIns.pending = settle({
      vscode,
      standIns,
      added,
      generation,
      waitMilliseconds
    }).catch(() => undefined);
  }
}

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {StandIns} parts.standIns
 * @param {ChatSession[]} parts.added
 * @param {number} parts.generation  The look this probe answers
 * @param {number} [parts.waitMilliseconds]
 */
async function settle({ vscode, standIns, added, generation, waitMilliseconds }) {
  const { items, carried, description } = standIns;
  const results = await probeProposals({
    vscode,
    types: added.map(({ type }) => type),
    expected: proposalsOf(description),
    ownId: description["identifier"]?.value ?? `${description["publisher"]}.${description["name"]}`,
    waitMilliseconds
  });
  if (generation !== standIns.generation) {
    return;
  }

  for (const { type, displayName } of added) {
    if (results.get(type)?.state === "passed") {
      carried.add(type);
      removeStandIn({
        items,
        type
      });
    } else {
      carried.delete(type);
      showStandIn({
        vscode,
        items,
        type,
        displayName
      });
    }
  }
}

module.exports = {
  loadedSessions,
  standInForSessions
};
