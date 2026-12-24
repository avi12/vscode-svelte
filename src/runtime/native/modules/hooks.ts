// How Node resolves and loads one graph's module versions and the modules that stand for what the loader holds

import type { RegisterHooksOptions } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VSCODE_SPECIFIER } from "#runtime/native/options.ts";
import { processWide } from "#runtime/shared/process-wide.ts";

import { EXTERNAL_PREFIX } from "./evaluator/namespace.ts";
import type { handleRegistry } from "./tracked/handle-registry.ts";
import { standInSource } from "./tracked/stand-in.ts";

/** The global by which each graph's module that stands for `vscode` reaches its API. */
export const API_REGISTRY = "vscodeHotApis";

function isApis(value: unknown): value is Map<string, unknown> {
  return value instanceof Map;
}

/** The APIs of the graphs in this process, by token. */
export function apis() {
  return processWide({
    key: API_REGISTRY,
    is: isApis,
    create: () => new Map<string, unknown>()
  });
}

interface HookParts {
  /** What the URLs of this graph's versions hold. */
  ownMark: string;
  /** The URL of the module that stands for `vscode`. */
  apiUrl: string;
  /** Answers the API where that module runs. */
  apiExpression: string;
  /** The object that module exports the properties of. */
  api: unknown;
  /**
   * Whether a file is of the extension's dependencies,
   * whose `import` of `vscode` is answered too.
   */
  isDependency: ((file: string) => boolean) | undefined;
  /** The stand-ins of the builtins whose handles are noted. */
  tracked: ReturnType<typeof handleRegistry> | undefined;
  /** The version an import of an id gets now. */
  currentVersionOf: (id: string) => { url: string } | undefined;
  /** The source of each version Node has not loaded, by URL. */
  unloaded: Map<string, string>;
  /** Told of each version Node loads, which it keeps for good. */
  onLoaded?: ((source: string) => void) | undefined;
}

/** The loader hooks that serve project modules from the graph. */
export function graphHooks(parts: HookParts) {
  const { ownMark, apiUrl, apiExpression, api, isDependency, tracked, currentVersionOf, unloaded, onLoaded } = parts;

  function isDependencyUrl(url: string | undefined) {
    return url?.startsWith("file:") === true && isDependency?.(fileURLToPath(url)) === true;
  }

  const hooks: RegisterHooksOptions = {
    // Everything that is not this graph's goes on to the other hooks untouched: the extension host is shared
    resolve(specifier, context, nextResolve) {
      const isOwnParent = context.parentURL?.includes(ownMark) ?? false;
      const isOwnUrl = specifier.includes(ownMark);
      if (isOwnUrl) {
        return {
          url: specifier,
          shortCircuit: true
        };
      }

      const isApiImport = specifier === VSCODE_SPECIFIER && (isOwnParent || isDependencyUrl(context.parentURL));
      if (isApiImport) {
        return {
          url: apiUrl,
          shortCircuit: true
        };
      }

      if (!isOwnParent) {
        return nextResolve(specifier, context);
      }

      const standIn = tracked?.resolve(specifier);
      if (standIn) {
        return {
          url: standIn,
          shortCircuit: true
        };
      }

      if (specifier.startsWith(EXTERNAL_PREFIX)) {
        return {
          url: specifier.slice(EXTERNAL_PREFIX.length),
          shortCircuit: true
        };
      }

      const version = currentVersionOf(specifier);
      if (version) {
        return {
          url: version.url,
          shortCircuit: true
        };
      }

      if (path.isAbsolute(specifier)) {
        throw new Error(`${specifier} could not be built; the log above says why`);
      }

      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === apiUrl) {
        return {
          format: "module",
          source: standInSource({
            expression: apiExpression,
            value: api
          }),
          shortCircuit: true
        };
      }

      const standIn = tracked?.standInOf(url);
      if (standIn) {
        return {
          format: "module",
          source: standInSource(standIn),
          shortCircuit: true
        };
      }

      if (!url.includes(ownMark)) {
        return nextLoad(url, context);
      }

      const source = unloaded.get(url);
      if (source === undefined) {
        throw new Error(`No code for ${url}`);
      }

      unloaded.delete(url);
      onLoaded?.(source);
      return {
        format: "module",
        source,
        shortCircuit: true
      };
    }
  };
  return hooks;
}
