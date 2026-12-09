// The surfaces of the live API, each a stand-in that requires and builds its module when first touched. Making them
// loads nothing; a surface built by another one's first touch is built then, with the current version of its module.

import type { VscodeModule } from "#runtime/live-api.ts";
import type { Register as customEditorsRegister } from "#runtime/live/custom/custom-editors.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import type * as indexTypes from "#runtime/live/kept/index.ts";
import type * as insetsTypes from "#runtime/live/surfaces/insets.ts";
import type { createOrphanPanels } from "#runtime/live/surfaces/orphan-panels.ts";
import type { Register } from "#runtime/live/surfaces/views.ts";
import type { createShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createSurfaceHolders, deferred, lazily, withLazyMembers } from "./lazy.ts";
import { EXTENSION_MEMBERS, KEPT_MEMBERS } from "./members.ts";
import {
  backupsModule,
  clientsModule,
  commandLinksModule,
  contributionsModule,
  customEditorsModule,
  documentedIdsModule,
  documentOptionsModule,
  generationClockModule,
  generationModule,
  insetsModule,
  keptModule,
  operationsModule,
  orphanPanelsModule,
  ownModule,
  progressModule,
  registryModule,
  shownPagesModule,
  surfacesModule,
  viewsModule
} from "./modules.ts";

/** What the message's key takes for the declared sources of a development page. */
const SOURCES_SUFFIX = "/csp";

/**
 * Makes the stand-ins of the surfaces.
 * @param parts - What `createLiveApi` was given
 */
export function createLazyParts(parts: {
  vscode: VscodeModule;
  swapMessage: string;
  store: Store;
  ownerOf: (() => string | undefined) | undefined;
  panelState: Parameters<typeof createOrphanPanels>[0]["state"];
  note: ((line: string) => void) | undefined;
  treeItem: Parameters<typeof indexTypes.createKept>[0]["treeItem"];
  manifest: () => unknown;
  ownId: () => string | undefined;
  hasPageClient: boolean | undefined;
}) {
  const { vscode, swapMessage, store, ownerOf, panelState, note, treeItem, manifest, ownId } = parts;

  const { hold, rebuild } = createSurfaceHolders(
    store.state({
      name: "builtSurfaces",
      create: () => new Set<string>()
    })
  );

  const generationBuilt = lazily(() => {
    const built = generationModule().createGeneration({
      ...(ownerOf && {
        ownerOf
      }),
      store
    });
    wrapNamespaces(built);
    return built;
  });
  const generation = deferred(generationBuilt);

  const clock = lazily(() => generationClockModule().createGenerationClock(store));
  const handles = deferred(
    lazily(() => {
      const registry = registryModule();
      return registry.createHandles({
        store,
        clock: clock.get(),
        currentScope: () => generation.currentScope(),
        isEntered: () => generation.isEntered(),
        resetContext: key => vscode.commands?.executeCommand?.(registry.SET_CONTEXT, key, undefined)
      });
    })
  );

  /** The operations in flight, made at their first use. */
  const operations = deferred(
    hold({
      name: "operations",
      build: () =>
        operationsModule().createOperations({
          handles,
          store
        })
    })
  );

  const pages = deferred(
    hold({
      name: "pages",
      build() {
        const { createCommandLinks } = commandLinksModule();
        const sources = `${swapMessage}${SOURCES_SUFFIX}`;

        const shown: ReturnType<typeof createShownPages> = shownPagesModule().createShownPages({
          note,
          store,
          sources,
          ...(parts.hasPageClient && {
            client: clientsModule().createPageClients({
              vscode,
              swapMessage,
              note,
              store
            })
          }),
          widen: documentOptionsModule().createWidening({
            vscode,
            ownId
          }),
          links: createCommandLinks({
            vscode,
            swapMessage,
            note,
            store,
            shell: `<meta name="${sources}"`,
            optionsOf: webview => shown.readOptions(webview)
          })
        });
        return shown;
      }
    })
  );

  const surfaces = deferred(
    hold({
      name: "surfaces",
      build: () =>
        surfacesModule().createSurfaces({
          vscode,
          generation,
          swapMessage,
          store,
          pages
        })
    })
  );

  const storage = deferred(lazily(() => backupsModule().backupStorage(store)));
  const panels = deferred(
    hold({
      name: "panels",
      build: () =>
        orphanPanelsModule().createOrphanPanels({
          window: vscode.window,
          state: panelState,
          store
        })
    })
  );
  const linkCommands = deferred(
    hold({
      name: "linkCommands",
      build: () =>
        commandLinksModule().createLinkCommands({
          vscode,
          ownId,
          store
        })
    })
  );

  const kept = deferred(
    hold({
      name: "kept",
      build: () =>
        keptModule().createKept({
          vscode,
          generation,
          surfaces,
          createPanel: panels.overrides.createWebviewPanel,
          registerSerializer: panels.overrides.registerWebviewPanelSerializer,
          swapMessage,
          store,
          lasting: handles.lasting,
          ...(treeItem && {
            treeItem
          }),
          isContributed(viewId) {
            const description = manifest();
            const contributes = isObject(description) ? description["contributes"] : undefined;
            // With no description there is nothing to tell by
            return (
              !isObject(contributes) ||
              contributionsModule()
                .entriesAt({
                  contributes,
                  key: "views"
                })
                .some((view: { id?: unknown }) => view.id === viewId)
            );
          }
        })
    })
  );

  const views = hold({
    name: "views",
    build: () =>
      viewsModule().createViewRegistrar({
        window: vscode.window,
        surfaces,
        store
      })
  });
  const customEditors = hold({
    name: "customEditors",
    build: () =>
      customEditorsModule().createCustomEditorRegistrar({
        destination: backupsModule().backupDestination({
          vscode,
          storage
        }),
        vscode,
        generation,
        surfaces,
        owners: handles,
        note,
        store
      })
  });
  const insets = hold({
    name: "insets",
    build: () =>
      insetsModule().createInsetKeeper({
        window: vscode.window,
        store,
        pages
      })
  });
  const commandCaller = lazily(() => {
    const { commands } = vscode;
    const method = commands?.executeCommand;
    if (!commands || !method) {
      throw new Error("VS Code gives no executeCommand");
    }

    return generation.caller({
      real: commands,
      method
    });
  });
  function requireExtensions() {
    if (!vscode.extensions) {
      throw new Error("VS Code gives no extensions");
    }

    return vscode.extensions;
  }
  const lookups = hold({
    name: "lookups",
    build: () =>
      ownModule().createExtensionLookups({
        extensions: requireExtensions(),
        generation,
        store,
        manifest,
        ownId
      })
  });

  /** The functions the live API answers in place of each namespace's own; those of `live/kept/` are read lazily. */
  function overridesByNamespace() {
    const window = withLazyMembers({
      target: {
        registerWebviewViewProvider: (...args: Parameters<Register>) =>
          views.get().registerWebviewViewProvider(...args),
        registerCustomEditorProvider: (...args: Parameters<customEditorsRegister>) =>
          customEditors.get().register(...args),
        ...(vscode.window?.withProgress && {
          withProgress: progressModule().createWithProgress({
            operations,
            currentScope: () => generation.currentScope(),
            generationOf: () => clock.get().tagFor(generation.currentScope()).generation,
            real: (options, task) => vscode.window?.withProgress?.(options, task)
          })
        }),
        ...store.escape({
          prefix: "api.window",
          functions: {
            createWebviewTextEditorInset: (
              ...args: Parameters<ReturnType<typeof insetsTypes.createInsetKeeper>["create"]>
            ) => generation.adopt(insets.get().create(...args))
          }
        })
      },
      names: KEPT_MEMBERS["window"] ?? [],
      resolve: () => kept.namespaces.window
    });
    const commands = withLazyMembers({
      target: {
        ...(vscode.commands?.executeCommand &&
          store.escape({
            prefix: "api.commands",
            functions: {
              executeCommand(...args: unknown[]) {
                handles.noteCommand(args);
                // Required at the call, so it is the one the plan was noted in
                return commandCaller.get()(...documentedIdsModule().rewriteArguments(args));
              }
            }
          }))
      },
      names: KEPT_MEMBERS["commands"] ?? [],
      resolve: () => kept.namespaces.commands
    });
    const others = Object.entries(KEPT_MEMBERS)
      .filter(([name]) => name !== "window" && name !== "commands")
      .map(([name, names]) => [
        name,
        withLazyMembers({
          target: {},
          names,
          resolve() {
            const byName: Partial<Record<string, object>> = kept.namespaces;
            const namespace = byName[name];
            return isObject(namespace) ? namespace : {};
          }
        })
      ]);
    const overrides: Record<string, Readonly<Record<PropertyKey, unknown>>> = {
      window,
      commands,
      ...Object.fromEntries(others),
      ...(vscode.extensions && {
        extensions: withLazyMembers({
          target: {},
          names: EXTENSION_MEMBERS,
          resolve: () => lookups.get()
        })
      })
    };
    return overrides;
  }

  /**
   * Wraps each namespace with its overrides.
   * @param built - Window first, so its cached wrapper carries the overrides
   */
  function wrapNamespaces(built: Generation) {
    for (const [name, overrides] of Object.entries(overridesByNamespace())) {
      const modules: unknown = vscode;
      const real = isObject(modules) ? modules[name] : undefined;
      if (isObject(real)) {
        built.wrap({
          real,
          overrides
        });
      }
    }
  }

  rebuild();

  return {
    generation,
    handles,
    operations,
    surfaces,
    storage,
    panels,
    linkCommands,
    kept,
    views,
    customEditors,
    insets
  };
}
