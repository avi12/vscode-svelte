// The surfaces of the live API, each a stand-in that requires and builds its module when first touched. Making them
// loads nothing; a surface built by another one's first touch is built then, with the current version of its module.

import type * as contributionsTypes from "#runtime/entrypoints/contributions.ts";
import type { VscodeModule } from "#runtime/live-api.ts";
import type * as backupsTypes from "#runtime/live/custom/backups.ts";
import type * as customEditorsTypes from "#runtime/live/custom/custom-editors.ts";
import type { Register as customEditorsRegister } from "#runtime/live/custom/custom-editors.ts";
import type * as ownTypes from "#runtime/live/extensions/own.ts";
import type * as generationTypes from "#runtime/live/generation.ts";
import type { Generation } from "#runtime/live/generation.ts";
import type * as registryTypes from "#runtime/live/handles/registry.ts";
import type * as insetsTypes from "#runtime/live/insets.ts";
import type * as indexTypes from "#runtime/live/kept/index.ts";
import type * as operationsTypes from "#runtime/live/operations.ts";
import type * as orphanPanelsTypes from "#runtime/live/orphan-panels.ts";
import type { createOrphanPanels } from "#runtime/live/orphan-panels.ts";
import type * as progressTypes from "#runtime/live/progress.ts";
import type * as surfacesTypes from "#runtime/live/surfaces.ts";
import type * as viewsTypes from "#runtime/live/views.ts";
import type { Register } from "#runtime/live/views.ts";
import type * as commandLinksTypes from "#runtime/live/webviews/command-links.ts";
import type * as documentOptionsTypes from "#runtime/live/webviews/document-options.ts";
import type * as clientsTypes from "#runtime/live/webviews/page-client/clients.ts";
import type * as shownPagesTypes from "#runtime/live/webviews/shown-pages.ts";
import type { createShownPages } from "#runtime/live/webviews/shown-pages.ts";
import type * as generationClockTypes from "#runtime/relay/generation-clock.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { deferred, lazily, withLazyMembers } from "./lazy.ts";
import { EXTENSION_MEMBERS, KEPT_MEMBERS } from "./members.ts";

function generationModule(): typeof generationTypes {
  return require("#runtime/live/generation.ts");
}

function generationClockModule(): typeof generationClockTypes {
  return require("#runtime/relay/generation-clock.ts");
}

function registryModule(): typeof registryTypes {
  return require("#runtime/live/handles/registry.ts");
}

function operationsModule(): typeof operationsTypes {
  return require("#runtime/live/operations.ts");
}

function commandLinksModule(): typeof commandLinksTypes {
  return require("#runtime/live/webviews/command-links.ts");
}

function shownPagesModule(): typeof shownPagesTypes {
  return require("#runtime/live/webviews/shown-pages.ts");
}

function clientsModule(): typeof clientsTypes {
  return require("#runtime/live/webviews/page-client/clients.ts");
}

function documentOptionsModule(): typeof documentOptionsTypes {
  return require("#runtime/live/webviews/document-options.ts");
}

function surfacesModule(): typeof surfacesTypes {
  return require("#runtime/live/surfaces.ts");
}

function backupsModule(): typeof backupsTypes {
  return require("#runtime/live/custom/backups.ts");
}

function orphanPanelsModule(): typeof orphanPanelsTypes {
  return require("#runtime/live/orphan-panels.ts");
}

function keptModule(): typeof indexTypes {
  return require("#runtime/live/kept/index.ts");
}

function contributionsModule(): typeof contributionsTypes {
  return require("#runtime/entrypoints/contributions.ts");
}

function viewsModule(): typeof viewsTypes {
  return require("#runtime/live/views.ts");
}

function customEditorsModule(): typeof customEditorsTypes {
  return require("#runtime/live/custom/custom-editors.ts");
}

function insetsModule(): typeof insetsTypes {
  return require("#runtime/live/insets.ts");
}

function ownModule(): typeof ownTypes {
  return require("#runtime/live/extensions/own.ts");
}

function progressModule(): typeof progressTypes {
  return require("#runtime/live/progress.ts");
}

/** What the message's key takes for the declared sources of a development page. */
const SOURCES_SUFFIX = "/csp";

/** @param parts - What `createLiveApi` was given */
export function createLazyParts(parts: {
  vscode: VscodeModule;
  swapMessage: string;
  store: Store;
  ownerOf: (() => string | undefined) | undefined;
  panelState: Parameters<typeof createOrphanPanels>[0]["state"];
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
        registerWebviewViewProvider: (...args: Parameters<Register>) =>
          views.get().registerWebviewViewProvider(...args),
        registerCustomEditorProvider: (...args: Parameters<customEditorsRegister>) =>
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
                  ...require("#runtime/companions/manifest/documented-ids.ts").rewriteArguments(args)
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
  function wrapNamespaces(built: Generation) {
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
