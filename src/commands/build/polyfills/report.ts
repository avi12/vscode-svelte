// What a build says of the JavaScript it had to add, or could not
import table from "#shared/engines/engines.generated.json" with { type: "json" };
import type { OldestEngines } from "#shared/engines/oldest-engines.ts";

import { Runtime } from "./polyfills.ts";
import type { Lacked, Missing, Polyfills } from "./polyfills.ts";

/** What of VS Code an engine is of: a window and the desktop's extension hosts, or the Node of a remote window's. */
type Engine = "chromium" | "remoteV8";

const EVERY_VERSION = "every VS Code so far";

/** The first VS Code whose engine is at least of that Chrome, or `undefined` while none is. */
export function firstVersionWith({ chrome = Infinity, engine }: { chrome: number | undefined; engine: Engine }) {
  return table.find(row => row[engine] >= chrome)?.vscode;
}

/** Which of the supported VS Codes lack an API, by where the bundle runs. */
function whereLacked({ api: { chrome, runtime }, engines }: { api: Lacked; engines: OldestEngines }) {
  const { chromium, nodeV8 } = engines;
  const from = chrome ?? Infinity;
  const places: string[] = [];
  if (from > chromium) {
    const version = firstVersionWith({
      chrome,
      engine: "chromium"
    });
    if (version === undefined) {
      return [EVERY_VERSION];
    }

    places.push(`VS Code before ${version}`);
  }

  // An extension that never runs in one has the desktop's engine alone
  const isRemote = runtime === Runtime.NODE && nodeV8 < chromium;
  const isLackedRemotely = isRemote && from > nodeV8;
  if (isLackedRemotely) {
    const version = firstVersionWith({
      chrome,
      engine: "remoteV8"
    });
    places.push(version === undefined ? "every remote window so far" : `remote windows before ${version}`);
  }

  return places.length > 0 ? places : ["vscode.dev outside Chromium"];
}

/** The one line that says what was added and until when it is needed, if anything was. */
export function addedLine({ added, engines }: Polyfills) {
  if (added.length === 0) {
    return undefined;
  }

  const places = new Map<string, Set<string>>();
  for (const api of added) {
    const lacking = whereLacked({
      api,
      engines
    });
    for (const name of api.names) {
      places.set(name, new Set([...(places.get(name) ?? []), ...lacking]));
    }
  }

  const groups = Map.groupBy(places, ([, where]) => (where.has(EVERY_VERSION) ? EVERY_VERSION : [...where].join(", ")));
  const parts = [...groups].map(([where, names]) => `${names.map(([name]) => name).join(", ")} (${where})`);
  return `Polyfills added for what lacks them: ${parts.join("; ")}`;
}

/** Why an API is missing, and what to do about it. */
function reasonOf({ chrome, runtime, isRefused, engines }: Missing & { engines: OldestEngines }) {
  const isRemote = runtime === Runtime.NODE && engines.nodeV8 < engines.chromium;
  const version = firstVersionWith({
    chrome,
    engine: isRemote ? "remoteV8" : "chromium"
  });
  const reason = isRefused ? "`polyfills` is `false`" : "no polyfill can bring it";
  return version === undefined ? reason : `${reason}: raise \`engines.vscode\` to ^${version}, or do without it`;
}

/** A warning for each API that a bundle uses and that the oldest engine it runs on lacks. */
export function missingWarnings({ missing, engines }: Polyfills) {
  const warnings = missing.map(api => {
    const where = whereLacked({
      api,
      engines
    }).join(" and ");
    const reason = reasonOf({
      ...api,
      engines
    });
    return `${api.files.join(", ")}: ${api.names.map(name => `\`${name}\``).join(", ")} is missing in ${where}, and ${reason}`;
  });
  return [...new Set(warnings)];
}
