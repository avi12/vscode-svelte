// @ts-check
// A dev companion that carries a gated contribution is written as a built-in extension (`isBuiltin`), which VS Code keeps
// the proposed APIs of without a flag. This checks that it did: the companion is found in the extension host, and its
// manifest still names the proposals the source declares
"use strict";

/** How long the companion is given to appear, and how often it is looked for. */
const WAIT_MILLISECONDS = 10_000;
const POLL_MILLISECONDS = 250;

/**
 * - `passed`: a companion carries the type, with the proposals
 * - `filtered`: it is there, but VS Code cleared its proposals
 * - `unverifiable`: none was seen in time, such as in a host whose `getExtension` cannot see companions
 * @typedef {"passed" | "filtered" | "unverifiable"} ProbeState
 */
/** @typedef {{ state: ProbeState, carrier?: string, missing?: string[] }} ProbeResult */

/** @param {unknown} packageJson @returns {string[]} */
function proposalsOf(packageJson) {
  const proposals = Object(packageJson).enabledApiProposals;
  return Array.isArray(proposals) ? proposals.filter(name => typeof name === "string") : [];
}

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string} parts.type  A chat session type
 * @param {string | undefined} parts.ownId  The running extension, which holds the type in the installed manifest too
 * @returns {{ id: string, packageJSON: unknown } | undefined} The companion that contributes the type
 */
function findCarrier({ vscode, type, ownId }) {
  /** @type {readonly any[]} */
  const all = vscode.extensions?.all ?? [];
  return all.find(extension => {
    const isOwn = String(extension.id).toLowerCase() === ownId?.toLowerCase();
    const sessions = Object(extension.packageJSON?.contributes).chatSessions;
    return !isOwn && Array.isArray(sessions) && sessions.some(session => session?.type === type);
  });
}

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string} parts.type
 * @param {string | undefined} parts.ownId
 * @param {string[]} parts.expected  The proposals the source manifest declares
 * @returns {ProbeResult | undefined} Nothing until a companion carries the type
 */
function look({ vscode, type, ownId, expected }) {
  const carrier = findCarrier({
    vscode,
    type,
    ownId
  });
  if (!carrier) {
    return undefined;
  }

  const held = proposalsOf(carrier.packageJSON);
  const missing = expected.filter(name => !held.includes(name));
  const isKept = expected.length > 0 && missing.length === 0;
  return isKept
    ? {
        state: "passed",
        carrier: carrier.id
      }
    : {
        state: "filtered",
        carrier: carrier.id,
        missing
      };
}

/**
 * Looks for the companion of each chat session type until it shows or the wait is over.
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string[]} parts.types
 * @param {string[]} parts.expected  The proposals the source manifest declares
 * @param {string} [parts.ownId]
 * @param {number} [parts.waitMilliseconds]
 * @param {number} [parts.pollMilliseconds]
 * @returns {Promise<Map<string, ProbeResult>>}
 */
async function probeProposals({
  vscode,
  types,
  expected,
  ownId,
  waitMilliseconds = WAIT_MILLISECONDS,
  pollMilliseconds = POLL_MILLISECONDS
}) {
  /** @type {Map<string, ProbeResult>} */
  const results = new Map();
  const deadline = Date.now() + waitMilliseconds;
  for (;;) {
    for (const type of types) {
      const found = results.has(type)
        ? undefined
        : look({
            vscode,
            type,
            ownId,
            expected
          });
      if (found) {
        results.set(type, found);
      }
    }

    const isDone = results.size === types.length || Date.now() >= deadline;
    if (isDone) {
      break;
    }

    await new Promise(resolve => {
      const timer = setTimeout(resolve, pollMilliseconds);
      // A look that is still waiting must not keep the host from ending
      timer.unref?.();
    });
  }

  for (const type of types) {
    if (!results.has(type)) {
      results.set(type, { state: "unverifiable" });
    }
  }

  return results;
}

module.exports = {
  probeProposals,
  proposalsOf
};
