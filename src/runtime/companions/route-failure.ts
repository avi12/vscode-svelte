// A hot swap that relies on how VS Code behaves, and what is said when VS Code no longer behaves so. Only this
// says that: an error of the extension's own code keeps its own message.

/** The routes, each by what it applies. */
export const Route = {
  CONTRIBUTIONS: "the changed contributions",
  MANIFEST: "the changed manifest, to the running extension",
  COLORS: "the changed contributed colors",
  VIEWS: "showing the swapped views again"
} as const satisfies Record<string, string>;

/** One of the ways a companion extension can be applied. */
export type RouteName = (typeof Route)[keyof typeof Route];

/** VS Code did not do what a route relies on. */
export class RouteError extends Error {
  readonly route: RouteName;

  /** An error of one route, with the detail of what went wrong on it. */
  constructor(route: RouteName, detail: string) {
    super(detail);
    this.name = "RouteError";
    this.route = route;
  }
}

/** The log message that explains a failed route on this version of VS Code. */
export function formatRouteFailure({ error, version }: { error: RouteError; version: string }) {
  return (
    `vscode-svelte: not applied: ${error.route} (${error.message}). Reload the window yourself to apply it. ` +
    `vscode-svelte's dev server needs an update to restore this hot swap (VS Code ${version}).`
  );
}
