import { chatSessionsOf, contributesOf } from "#runtime/shared/zod/manifest.ts";
import { isString, itemsOf, membersOf } from "#runtime/shared/zod/shapes.ts";

// A dev companion that carries a gated contribution is written as a built-in extension (`isBuiltin`), which VS Code keeps
// the proposed APIs of without a flag. This checks that it did: the companion is found in the extension host, and its
// manifest still names the proposals the source declares

/** How long the companion is given to appear, and how often it is looked for. */
const WAIT_MILLISECONDS = 10_000;
const POLL_MILLISECONDS = 250;

/**
 * `passed`: a companion carries the type, with the proposals
 * - `filtered`: it is there, but VS Code cleared its proposals
 * - `unverifiable`: none was seen in time, such as in a host whose `getExtension` cannot see companions
 */
type ProbeState = "passed" | "filtered" | "unverifiable";
interface ProbeResult {
  state: ProbeState;
  carrier?: string;
  missing?: string[];
}

/** What the probe reads of the `vscode` API. */
export interface ProbedHost {
  extensions?: {
    all?: readonly {
      id: string;
      packageJSON?: unknown;
    }[];
  };
}

/** The API proposals that a manifest enables. */
export function proposalsOf(packageJson: unknown) {
  return itemsOf(membersOf(packageJson)["enabledApiProposals"]).filter(isString);
}

/** An installed extension that enables the proposals a probe can ask for. */
function findCarrier({
  vscode,
  type,
  ownId
}: {
  vscode: ProbedHost;
  /** A chat session type */
  type: string;
  /** The running extension, which holds the type in the installed manifest too */
  ownId: string | undefined;
}) {
  const all = vscode.extensions?.all ?? [];
  return all.find(extension => {
    const isOwn = String(extension.id).toLowerCase() === ownId?.toLowerCase();
    return !isOwn && chatSessionsOf(contributesOf(extension.packageJSON)).some(session => session.type === type);
  });
}

/** Asks the API once whether the proposals are usable. */
function look({
  vscode,
  type,
  ownId,
  expected
}: {
  vscode: ProbedHost;
  type: string;
  ownId: string | undefined;
  /** The proposals the source manifest declares */
  expected: string[];
}) {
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
  const result: ProbeResult = isKept
    ? {
        state: "passed",
        carrier: carrier.id
      }
    : {
        state: "filtered",
        carrier: carrier.id,
        missing
      };
  return result;
}

/** Looks for the companion of each chat session type until it shows or the wait is over. */
export async function probeProposals({
  vscode,
  types,
  expected,
  ownId,
  waitMilliseconds = WAIT_MILLISECONDS,
  pollMilliseconds = POLL_MILLISECONDS
}: {
  vscode: ProbedHost;
  types: string[];
  /** The proposals the source manifest declares */
  expected: string[];
  ownId?: string;
  waitMilliseconds?: number | undefined;
  pollMilliseconds?: number;
}) {
  const results: Map<string, ProbeResult> = new Map();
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
