// What the oldest VS Code an extension supports runs its code on. `engines.vscode` decides it, and everything that
// depends on it (build targets, polyfills, warnings) reads it here
import * as z from "zod";

import { compareVersions, lowestVersionOf } from "#runtime/shared/versions.ts";
import { readManifest } from "#shared/manifest/manifest.ts";

import table from "./engines.generated.json" with { type: "json" };

/** Runs only on the user's own machine, never on the server of a remote window. */
const UI_KIND = "ui";

/**
 * The oldest engines of one extension. A JavaScript engine is given as the Chrome version that shipped its V8, since
 * the support data of the web names those: 138 is V8 13.8.
 */
export interface OldestEngines {
  /** The lowest VS Code version that `engines.vscode` takes. */
  vscode: string;
  /** The Chromium of its windows: what a page runs on, its CSS included, and the desktop's web extension host. */
  chromium: number;
  /** The Node of its extension host, as `22.19`: the older one of the desktop's and the remote server's. */
  node: string;
  /**
   * The JavaScript engine of that Node extension host, as a Chrome version. In WSL, SSH, a dev container or a codespace
   * it is plain Node's, which is older than the desktop's.
   */
  nodeV8: number;
}

const manifestSchema = z.looseObject({
  engines: z.optional(z.looseObject({ vscode: z.optional(z.string()) })),
  extensionKind: z.optional(z.union([z.string(), z.array(z.string())]))
});

/** What {@link enginesFor} looks up. */
interface Supported {
  /** The manifest's `engines.vscode`. */
  range: string;
  /** Whether the extension never runs on the server of a remote window. */
  isLocalOnly: boolean;
}

/** The oldest engines of a range of VS Code versions. One that is newer than the table gets its newest row. */
export function enginesFor({ range, isLocalOnly }: Supported) {
  const [first] = table;
  const lowest = lowestVersionOf(range) ?? first?.vscode ?? "";
  const row =
    table.findLast(
      ({ vscode }) =>
        compareVersions({
          version: vscode,
          other: lowest
        }) <= 0
    ) ?? first;
  if (row === undefined) {
    throw new Error("engines.generated.json is empty: run `bun run gen:engines`");
  }

  const { chromium, node, remoteV8 } = row;
  return {
    vscode: lowest,
    chromium,
    node,
    nodeV8: isLocalOnly ? chromium : Math.min(chromium, remoteV8)
  } satisfies OldestEngines;
}

/** The oldest engines of the extension in `root`. */
export function oldestEnginesOf(root: string) {
  const { engines, extensionKind = [] } = readManifest({
    folder: root,
    schema: manifestSchema
  });
  const kinds = [extensionKind].flat();
  return enginesFor({
    range: engines?.vscode ?? "",
    isLocalOnly: kinds.length > 0 && kinds.every(kind => kind === UI_KIND)
  });
}
