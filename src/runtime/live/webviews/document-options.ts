// What makes VS Code load a new document for a webview's options, and what a development page can do without

import type { Uri, WebviewOptions } from "vscode";

import { lazyGuard } from "#runtime/shared/zod/guard.ts";

type Options = WebviewOptions;

const isUri = lazyGuard(z => z.custom<Uri>(value => typeof value === "object" || typeof value === "string"));

/** What widening reads of `vscode.extensions`. */
const isExtensions = lazyGuard(z =>
  z.custom<{ getExtension(id: string): unknown }>(
    value => typeof value === "object" && value !== null && "getExtension" in value
  )
);

const isExtension = lazyGuard(z => z.object({ extensionUri: z.optional(z.unknown()) }));

const isWorkspace = lazyGuard(z =>
  z.object({ workspaceFolders: z.optional(z.array(z.object({ uri: z.custom<Uri>() }))) })
);

/** What VS Code compares to tell whether options need a new document. */
export function documentOptions(options: Options | undefined) {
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
 */
export function needsNewDocument({ next, current = {} }: { next: Options; current: Options | undefined }) {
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
 */
export function createWidening({
  vscode,
  ownId
}: {
  vscode: {
    extensions?: unknown;
    workspace?: unknown;
  };
  ownId: () => string | undefined;
}) {
  return (options: Options) => {
    const asked = options?.localResourceRoots;
    if (!asked) {
      return options;
    }

    const id = ownId();
    const { extensions, workspace } = vscode;
    const canLookUp = id !== undefined && isExtensions(extensions);
    const extension = canLookUp ? extensions.getExtension(id) : undefined;
    const own = isExtension(extension) && isUri(extension.extensionUri) ? extension.extensionUri : undefined;
    const folders = isWorkspace(workspace) ? (workspace.workspaceFolders ?? []).map(folder => folder.uri) : [];
    const roots = [...asked, ...(own ? [own] : []), ...folders];
    // The same object's own hidden marks stay: `mergedOptions` notes what the caller set on it
    const widened = Object.defineProperties({}, Object.getOwnPropertyDescriptors(options));
    return Object.assign(widened, {
      localResourceRoots: [...new Map(roots.map(root => [String(root), root])).values()]
    });
  };
}
