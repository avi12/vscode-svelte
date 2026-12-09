// The surfaces of the live API, each a stand-in that requires and builds its module when first touched. Making them
// loads nothing; a surface built by another one's first touch is built then, with the current version of its module.

import { deferred, lazily, withLazyMembers } from "./lazy.ts";
import { EXTENSION_MEMBERS, KEPT_MEMBERS } from "./members.ts";

function generationModule(): typeof import("../generation.ts") {
  return require("../generation.ts");
}

function generationClockModule(): typeof import("../../relay/generation-clock.ts") {
  return require("../../relay/generation-clock.ts");
}

function registryModule(): typeof import("../handles/registry.ts") {
  return require("../handles/registry.ts");
}

function operationsModule(): typeof import("../operations.ts") {
  return require("../operations.ts");
}

function commandLinksModule(): typeof import("../webviews/command-links.ts") {
  return require("../webviews/command-links.ts");
}

function shownPagesModule(): typeof import("../webviews/shown-pages.ts") {
  return require("../webviews/shown-pages.ts");
}

function clientsModule(): typeof import("../webviews/page-client/clients.ts") {
  return require("../webviews/page-client/clients.ts");
}

function documentOptionsModule(): typeof import("../webviews/document-options.ts") {
  return require("../webviews/document-options.ts");
}

function surfacesModule(): typeof import("../surfaces.ts") {
  return require("../surfaces.ts");
}

function backupsModule(): typeof import("../custom/backups.ts") {
  return require("../custom/backups.ts");
}

function orphanPanelsModule(): typeof import("../orphan-panels.ts") {
  return require("../orphan-panels.ts");
}

function keptModule(): typeof import("../kept/index.ts") {
  return require("../kept/index.ts");
}

function contributionsModule(): typeof import("../../entrypoints/contributions.ts") {
  return require("../../entrypoints/contributions.ts");
}

function viewsModule(): typeof import("../views.ts") {
  return require("../views.ts");
}

function customEditorsModule(): typeof import("../custom/custom-editors.ts") {
  return require("../custom/custom-editors.ts");
}

function insetsModule(): typeof import("../insets.ts") {
  return require("../insets.ts");
}

function ownModule(): typeof import("../extensions/own.ts") {
  return require("../extensions/own.ts");
}

function progressModule(): typeof import("../progress.ts") {
  return require("../progress.ts");
}

/** What the message's key takes for the declared sources of a development page. */
const SOURCES_SUFFIX = "/csp";

/** @param parts - What `createLiveApi` was given */
export function createLazyParts(parts: {
  vscode: import("../../live-api.ts").VscodeModule;
  swapMessage: string;
  store: import("../../swap/kernel.ts").Store;
  ownerOf: (() => string | undefined) | undefined;
  panelState: Parameters<typeof import("../orphan-panels.ts").createOrphanPanels>[0]["state"];
  note: ((line: string) => void) | undefined;
  treeItem: ((item: any) => any) | undefined;
  manifest: () => unknown;
  ownId: () => string | undefined;
  hasPageClient: boolean | undefined;
}) {
  const { vscode, swapMessage, store, ownerOf, panelState, note, treeItem, manifest, ownId } = parts;
  const modules = vscode as unknown as Record<string, object | undefined>;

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
    lazily(() =>
      operationsModule().createOperations({
        handles,
        store
      })
    )
  );

  const pages = deferred(
    lazily(() => {
      const { createCommandLinks } = commandLinksModule();
      const sources = `${swapMessage}${SOURCES_SUFFIX}`;

      const shown: ReturnType<typeof import("../webviews/shown-pages.ts").createShownPages> =
        shownPagesModule().createShownPages({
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
    })
  );

  const surfaces = deferred(
    lazily(() =>
      surfacesModule().createSurfaces({
        vscode,
        generation,
        swapMessage,
        store,
        pages
      })
    )
  );

  const storage = deferred(lazily(() => backupsModule().backupStorage(store)));
  const panels = deferred(
    lazily(() =>
      orphanPanelsModule().createOrphanPanels({
        window: vscode.window,
        state: panelState,
        store
      })
    )
  );
  const linkCommands = deferred(
    lazily(() =>
      commandLinksModule().createLinkCommands({
        vscode,
        ownId,
        store
      })
    )
  );

  const kept = deferred(
    lazily(() =>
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
          const description = Object(manifest());
          // With no description there is nothing to tell by
          return (
            description.contributes === undefined ||
            contributionsModule()
              .entriesAt({
                contributes: description.contributes,
                key: "views"
              })
              .some((view: { id?: unknown }) => view.id === viewId)
          );
        }
      })
    )
  );

  const views = lazily(() =>
    viewsModule().createViewRegistrar({
      window: vscode.window,
      surfaces,
      store
    })
  );
  const customEditors = lazily(() =>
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
  );
  const insets = lazily(() =>
    insetsModule().createInsetKeeper({
      window: vscode.window,
      store,
      pages
    })
  );
  const commandCaller = lazily(() => {
    const { commands } = vscode;
    return generation.caller({
      real: commands as object,
      method: commands?.executeCommand as Function
    });
  });
  const lookups = lazily(() =>
    ownModule().createExtensionLookups({
      extensions: vscode.extensions as NonNullable<typeof vscode.extensions>,
      generation,
      store,
      manifest,
      ownId
    })
  );

  /** The functions the live API answers in place of each namespace's own; those of `live/kept/` are read lazily. */
  function overridesByNamespace(): Record<string, Readonly<Record<PropertyKey, unknown>>> {
    const window = withLazyMembers({
      target: {
        registerWebviewViewProvider: (...args: Parameters<import("../views.ts").Register>) =>
          views.get().registerWebviewViewProvider(...args),
        registerCustomEditorProvider: (...args: Parameters<import("../custom/custom-editors.ts").Register>) =>
          customEditors.get().register(...args),
        ...(vscode.window?.withProgress && {
          withProgress: progressModule().createWithProgress({
            operations,
            currentScope: () => generation.currentScope(),
            generationOf: () => clock.get().tagFor(generation.currentScope()).generation,
            real: (...args: any[]) => vscode.window?.withProgress?.(...args)
          })
        }),
        ...store.escape({
          prefix: "api.window",
          functions: {
            createWebviewTextEditorInset: (editor: any, ...rest: any[]) =>
              generation.adopt(insets.get().create(editor, ...rest))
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
                return commandCaller.get()(
                  ...require("../../companions/manifest/documented-ids.ts").rewriteArguments(args)
                );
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
          resolve: () => (kept.namespaces as Record<string, Record<string, unknown>>)[name] ?? {}
        })
      ]);
    return {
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
  }

  /** @param built - Window first, so its cached wrapper carries the overrides */
  function wrapNamespaces(built: import("../generation.ts").Generation) {
    for (const [name, overrides] of Object.entries(overridesByNamespace())) {
      const real = modules[name];
      if (real) {
        built.wrap({
          real,
          overrides
        });
      }
    }
  }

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
