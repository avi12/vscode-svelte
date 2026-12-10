import type { ExtensionMode as vscodeExtensionMode } from "vscode";

import type * as pluginConfigurationsTypes from "#runtime/companions/manifest/plugin-configurations.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    "typescript.configurations": Record<string, unknown>;
  }
}

function pluginConfigurationsModule() {
  const loaded: typeof pluginConfigurationsTypes = require("#runtime/companions/manifest/plugin-configurations.ts");
  return loaded;
}
// What a live-developed extension reads of itself and of VS Code's TypeScript extension. The installed copy runs as
// from the Marketplace and holds hardly any contributions, so both are answered as the source would have them

const TYPESCRIPT_EXTENSION_ID = "vscode.typescript-language-features";

/** What this reads of an extension. */
interface Extension {
  id?: unknown;
  packageJSON?: unknown;
  exports?: unknown;
  activate?(): unknown;
}

// Checked by `in` alone, as reading `exports` runs VS Code's getter
const isExtension = lazyGuard(z =>
  z.custom<Extension>(value => {
    const activate = membersOf(value)["activate"];
    return typeof value === "object" && value !== null && (activate === undefined || typeof activate === "function");
  })
);

const isTypescriptExports = lazyGuard(z =>
  z.custom<{ getAPI(version: number): unknown }>(
    value => typeof value === "object" && value !== null && "getAPI" in value && typeof value.getAPI === "function"
  )
);

const isPluginApi = lazyGuard(z =>
  z.custom<{ configurePlugin(...args: unknown[]): unknown }>(
    value => typeof membersOf(value)["configurePlugin"] === "function"
  )
);

/** Where the context's mode differs from what developing the extension natively gives. */
export function developmentMode({
  vscode: { ExtensionMode },
  context
}: {
  vscode: Partial<Record<"ExtensionMode", typeof vscodeExtensionMode>>;
  context: object;
}) {
  const mode = "extensionMode" in context ? context.extensionMode : undefined;
  const isInstalled = ExtensionMode !== undefined && mode === ExtensionMode.Production;
  return isInstalled
    ? {
        extensionMode: ExtensionMode.Development
      }
    : {};
}

/**
 * `vscode.extensions`' lookups, which give this extension the manifest as it is now, and a TypeScript API that reaches
 * its server plugins where `dev` put them.
 */
export function createExtensionLookups({
  extensions,
  generation,
  store,
  manifest,
  ownId
}: {
  /** VS Code's namespace */
  extensions: {
    getExtension(...args: unknown[]): unknown;
    all: readonly unknown[];
  };
  generation: Generation;
  store: Store;
  /** The extension's description now */
  manifest: () => unknown;
  ownId: () => string | undefined;
}) {
  /** What each proxied plugin was configured with last, as they all share the proxy's one configuration. */
  const configurations = store.state({
    name: "typescript.configurations",
    create() {
      const kept: Record<string, unknown> = {};
      return kept;
    }
  });

  function configurableApi(api: unknown) {
    if (!isPluginApi(api)) {
      return api;
    }

    return generation.wrap({
      real: api,
      overrides: {
        configurePlugin(name: string, configuration: unknown) {
          // Required at the call, so it is the one the plan was noted in
          const { addressed } = pluginConfigurationsModule();
          return api.configurePlugin(
            ...addressed({
              configurations,
              name,
              configuration
            })
          );
        }
      }
    });
  }

  function configurableExports(exported: unknown) {
    if (!isTypescriptExports(exported)) {
      return exported;
    }

    return generation.wrap({
      real: exported,
      overrides: {
        getAPI: (version: number) => configurableApi(exported.getAPI(version))
      }
    });
  }

  function typescriptStandIn(extension: Extension) {
    return generation.wrap({
      real: extension,
      overrides: {
        get exports() {
          return configurableExports(extension.exports);
        },
        activate: async () => configurableExports(await extension.activate?.())
      }
    });
  }

  function standIn(extension: unknown) {
    if (!isExtension(extension)) {
      return extension;
    }

    const id = String(extension.id).toLowerCase();
    if (id === TYPESCRIPT_EXTENSION_ID) {
      return typescriptStandIn(extension);
    }

    const packageJSON = id === ownId()?.toLowerCase() ? manifest() : undefined;
    // VS Code's own object where it already holds the manifest, so it keeps what only that has
    return packageJSON === undefined || packageJSON === extension.packageJSON
      ? extension
      : generation.wrap({
          real: extension,
          overrides: {
            packageJSON
          }
        });
  }

  const answers = store.escape({
    prefix: "api.extensions",
    functions: {
      getExtension: (...args: unknown[]) => standIn(extensions.getExtension(...args)),
      all: () => extensions.all.map(standIn)
    }
  });
  return {
    getExtension: answers.getExtension,
    get all() {
      return answers.all();
    }
  };
}
