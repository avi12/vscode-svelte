// A renamed extension is another one to VS Code, with state, secrets and storage folders of its own. The old one hands
// its state and folders to its successor in memory, as both run in this extension host. Secrets stay behind: every
// extension of the host can read that memory, and there is no channel only the two share

import { cp } from "node:fs/promises";

import type { ExtensionContext } from "vscode";

import { codeOf, ErrorCode, messageOf } from "#runtime/shared/zod/errors.ts";
import { lazyShape } from "#runtime/shared/zod/guard.ts";
import { isMapOf } from "#runtime/shared/zod/shapes.ts";

/** What waits for each successor, by its id; a symbol every copy of the loader shares. */
const CARRIED = Symbol.for("vscode-svelte.carried-state");
const MEMENTOS = ["globalState", "workspaceState"] as const;
const FOLDERS = ["globalStorageUri", "storageUri"] as const;

type Context = ExtensionContext;
interface Carried {
  /** Each memento's entries */
  state: [(typeof MEMENTOS)[number], string, unknown][];
  /** Whether the old one holds secrets, which the new one is told */
  hasSecrets: boolean;
  /** The storage folders */
  folders: Partial<Record<(typeof FOLDERS)[number], string>>;
}

const isCarried = lazyShape<Carried>(z => ({
  state: z.array(z.tuple([z.enum(MEMENTOS), z.string(), z.unknown()])),
  hasSecrets: z.boolean(),
  folders: z.record(z.string(), z.optional(z.string()))
}));
const isWaiting = isMapOf(isCarried);

function waiting() {
  const found: unknown = Object.getOwnPropertyDescriptor(globalThis, CARRIED)?.value;
  if (isWaiting(found)) {
    return found;
  }

  const made = new Map<string, Carried>();
  Object.assign(globalThis, { [CARRIED]: made });
  return made;
}

/** Keeps what this extension holds for the extension `successor`. */
export async function leave({ context, successor }: { context: Context; successor: string }) {
  const secrets = (await context.secrets?.keys?.()) ?? [];

  const state: Carried["state"] = [];
  for (const name of MEMENTOS) {
    for (const key of context[name]?.keys() ?? []) {
      state.push([name, key, context[name].get(key)]);
    }
  }

  const carried: Carried = {
    state,
    hasSecrets: secrets.length > 0,
    folders: Object.fromEntries(FOLDERS.map(name => [name, context[name]?.fsPath]))
  };
  waiting().set(successor.toLowerCase(), carried);
}

/** Takes what a predecessor left for this extension, before any of its code runs. What it already holds stays. */
export async function receive({ context, log }: { context: Context; log: (line: string) => void }) {
  const id = context.extension?.id?.toLowerCase();
  if (id === undefined) {
    return;
  }

  const carried = waiting().get(id);
  if (!carried) {
    return;
  }

  waiting().delete(id);
  try {
    for (const [name, key, value] of carried.state) {
      if (context[name].get(key) === undefined) {
        await context[name].update(key, value);
      }
    }
    for (const name of FOLDERS) {
      const from = carried.folders[name];
      const to = context[name]?.fsPath;
      if (from && to) {
        await cp(from, to, {
          recursive: true,
          force: false
        }).catch(error => {
          // The old one never wrote any file
          if (codeOf(error) !== ErrorCode.MISSING) {
            throw error;
          }
        });
      }
    }
    const left = carried.hasSecrets ? "; its secrets stay with the old id, so enter them again" : "";
    log(`Took over the state and storage of the extension before the rename${left}`);
  } catch (error) {
    log(`Could not take over all of the renamed extension's data: ${messageOf(error)}`);
  }
}
