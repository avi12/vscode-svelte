// @ts-check
// A hot swap that relies on how VS Code behaves, and what is said when VS Code no longer behaves so. Only this
// says that: an error of the extension's own code keeps its own message.
"use strict";

/** The routes, each by what it applies. @satisfies {Record<string, string>} */
const Route = /** @type {const} */ ({
  CONTRIBUTIONS: "the changed contributions",
  MANIFEST: "the changed manifest, to the running extension",
  COLORS: "the changed contributed colors",
  VIEWS: "showing the swapped views again"
});

/** @typedef {(typeof Route)[keyof typeof Route]} RouteName */

/** VS Code did not do what a route relies on. */
class RouteError extends Error {
  /**
   * @param {RouteName} route
   * @param {string} detail  What was expected and did not happen
   */
  constructor(route, detail) {
    super(detail);
    this.name = "RouteError";
    this.route = route;
  }
}

/** @param {{ error: RouteError, version: string }} parts */
function formatRouteFailure({ error, version }) {
  return (
    `vscode-svelte: not applied: ${error.route} (${error.message}). Reload the window yourself to apply it. ` +
    `vscode-svelte's dev server needs an update to restore this hot swap (VS Code ${version}).`
  );
}

module.exports = {
  Route,
  RouteError,
  formatRouteFailure
};
