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

/**
 *
 */
export function proposalsOf(packageJson: unknown): string[] {
  const proposals = Object(packageJson).enabledApiProposals;
  return Array.isArray(proposals) ? proposals.filter(name => typeof name === "string") : [];
}

/** @returns The companion that contributes the type */
function findCarrier({
  vscode,
  type,
  ownId
}: {
  vscode: any;
  /** A chat session type */
  type: string;
  /** The running extension, which holds the type in the installed manifest too */
  ownId: string | undefined;
}):
  | {
      id: string;
      packageJSON: unknown;
    }
  | undefined {
  const all: readonly any[] = vscode.extensions?.all ?? [];
  return all.find(extension => {
    const isOwn = String(extension.id).toLowerCase() === ownId?.toLowerCase();
    const sessions = Object(extension.packageJSON?.contributes).chatSessions;
    return !isOwn && Array.isArray(sessions) && sessions.some(session => session?.type === type);
  });
}

/** @returns Nothing until a companion carries the type */
function look({
  vscode,
  type,
  ownId,
  expected
}: {
  vscode: any;
  type: string;
  ownId: string | undefined;
  /** The proposals the source manifest declares */
  expected: string[];
}): ProbeResult | undefined {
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

/** Looks for the companion of each chat session type until it shows or the wait is over. */
export async function probeProposals({
  vscode,
  types,
  expected,
  ownId,
  waitMilliseconds = WAIT_MILLISECONDS,
  pollMilliseconds = POLL_MILLISECONDS
}: {
  vscode: any;
  types: string[];
  /** The proposals the source manifest declares */
  expected: string[];
  ownId?: string;
  waitMilliseconds?: number | undefined;
  pollMilliseconds?: number;
}): Promise<Map<string, ProbeResult>> {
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
