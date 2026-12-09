// @ts-check
// What makes VS Code load a new document for a webview's options, and what a development page can do without
"use strict";

/** @typedef {import("vscode").WebviewOptions} Options */

/**
 * What VS Code compares to tell whether options need a new document.
 * @param {Options | undefined} options
 */
function documentOptions(options) {
  const { enableScripts = false, enableForms, enableCommandUris, localResourceRoots, portMapping } = options ?? {};
  return JSON.stringify([
    enableScripts,
    enableForms ?? enableScripts,
    enableCommandUris ?? false,
    localResourceRoots?.map(String) ?? null,
    portMapping ?? []
  ]);
}

/**
 * Whether an open development page lacks something `next` asks for. Command links go through the host, and a root
 * inside one the page already has is served.
 * @param {{ next: Options, current: Options | undefined }} parts
 */
function needsNewDocument({ next, current = {} }) {
  const isScripts = Boolean(next.enableScripts) && !current.enableScripts;
  const isForms = Boolean(next.enableForms ?? next.enableScripts) && !(current.enableForms ?? current.enableScripts);
  const isMapping = JSON.stringify(next.portMapping ?? []) !== JSON.stringify(current.portMapping ?? []);
  const roots = current.localResourceRoots?.map(String);
  const asked = next.localResourceRoots?.map(String);
  // No list is VS Code's own default, which differs from any list
  const isRoot =
    asked === undefined || roots === undefined
      ? asked !== roots
      : asked.some(root => !roots.some(held => root === held || root.startsWith(`${held.replace(/\/$/u, "")}/`)));
  return isScripts || isForms || isMapping || isRoot;
}

/**
 * A development webview's options with the local roots an edit is likely to add: the extension's folder and the
 * workspace's. An open document's roots cannot be added to.
 * @param {{ vscode: any, ownId: () => string | undefined }} parts
 */
function createWidening({ vscode, ownId }) {
  return (/** @type {Options} */ options) => {
    const asked = options?.localResourceRoots;
    if (!asked) {
      return options;
    }

    const id = ownId();
    const own = id === undefined ? undefined : vscode.extensions?.getExtension(id)?.extensionUri;
    const folders = (vscode.workspace?.workspaceFolders ?? []).map((/** @type {any} */ folder) => folder.uri);
    const roots = [...asked, own, ...folders].filter(Boolean);
    // The same object's own hidden marks stay: `mergedOptions` notes what the caller set on it
    const widened = Object.defineProperties({}, Object.getOwnPropertyDescriptors(options));
    return Object.assign(widened, {
      localResourceRoots: [...new Map(roots.map(root => [String(root), root])).values()]
    });
  };
}

module.exports = {
  documentOptions,
  needsNewDocument,
  createWidening
};
