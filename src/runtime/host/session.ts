// One run of the runtime's code over the core that outlives it: serves the host modules through `vscode-hot`, and on
// every edit re-evaluates only the edited modules and their importers, then switches the running generation in place

import type * as graphTypes from "./guard/graph.ts";
import { guardStart } from "./guard/start.ts";
import { startSession } from "./session/run.ts";

export type { Change, Session, Startup } from "./state/session-types.ts";

/** Required here, as it is what loads every other module. */
function graphModule() {
  const found: typeof graphTypes = require("./guard/graph.ts");
  return found;
}

// At this load, so a broken module fails it, while the running session is untouched
const graph = graphModule().loadGraph();

export const start = guardStart({
  graph,
  startSession: startup =>
    startSession({
      ...startup,
      graph
    })
});
