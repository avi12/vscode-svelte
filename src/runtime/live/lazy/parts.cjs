// @ts-check
// The surfaces of the live API, each a stand-in that requires and builds its module when first touched. Making them
// loads nothing; a surface built by another one's first touch is built then, with the current version of its module.
"use strict";
const { deferred, lazily, withLazyMembers } = require("./lazy.cjs");
const { EXTENSION_MEMBERS, KEPT_MEMBERS } = require("./members.cjs");

/** What the message's key takes for the declared sources of a development page. */
const SOURCES_SUFFIX = "/csp";

/**
 * @param {object} parts  What `createLiveApi` was given
 * @param {import("../../live-api.cjs").VscodeModule} parts.vscode
 * @param {string} parts.swapMessage
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {(() => string | undefined) | undefined} parts.ownerOf
 * @param {Parameters<typeof import("../orphan-panels.cjs").createOrphanPanels>[0]["state"]} parts.panelState
 * @param {((line: string) => void) | undefined} parts.note
 * @param {((item: any) => any) | undefined} parts.treeItem
 * @param {() => unknown} parts.manifest
 * @param {() => string | undefined} parts.ownId
 * @param {boolean | undefined} parts.hasPageClient
 */
function createLazyParts(parts) {
  const { vscode, swapMessage, store, ownerOf, panelState, note, treeItem, manifest, ownId } = parts;
  const modules = /** @type {Record<string, object | undefined>} */ (/** @type {unknown} */ (vscode));

  const generationBuilt = lazily(() => {
    const built = require("../generation.cjs").createGeneration({
      ...(ownerOf && {
        ownerOf
      }),
      store
    });
    wrapNamespaces(built);
    return built;
  });
  const generation = deferred(generationBuilt);

  const clock = lazily(() => require("../../relay/generation-clock.cjs").createGenerationClock(store));
  const handles = deferred(
    lazily(() => {
      const registry = require("../handles/registry.cjs");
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
      require("../operations.cjs").createOperations({
        handles,
        store
      })
    )
  );
  // Published where code that swaps finds it, so there is only ever this one
  Object(globalThis)[require("../invocations.cjs").OPERATIONS_SLOT] = operations;

  const pages = deferred(
    lazily(() => {
      const { createCommandLinks } = require("../webviews/command-links.cjs");
      const sources = `${swapMessage}${SOURCES_SUFFIX}`;
      /** @type {ReturnType<typeof import("../webviews/shown-pages.cjs").createShownPages>} */
      const shown = require("../webviews/shown-pages.cjs").createShownPages({
        note,
        store,
        sources,
        ...(parts.hasPageClient && {
          client: require("../webviews/page-client/clients.cjs").createPageClients({
            vscode,
            swapMessage,
            note,
            store
          })
        }),
        widen: require("../webviews/document-options.cjs").createWidening({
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
      require("../surfaces.cjs").createSurfaces({
        vscode,
        generation,
        swapMessage,
        store,
        pages
      })
    )
  );

  const storage = deferred(lazily(() => require("../custom/backups.cjs").backupStorage(store)));
  const panels = deferred(
    lazily(() =>
      require("../orphan-panels.cjs").createOrphanPanels({
        window: vscode.window,
        state: panelState,
        store
      })
    )
  );
  const linkCommands = deferred(
    lazily(() =>
      require("../webviews/command-links.cjs").createLinkCommands({
        vscode,
        ownId,
        store
      })
    )
  );

  const kept = deferred(
    lazily(() =>
      require("../kept/index.cjs").createKept({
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
            require("../../entrypoints/contributions.cjs")
              .entriesAt({
                contributes: description.contributes,
                key: "views"
              })
              .some((/** @type {{ id?: unknown }} */ view) => view.id === viewId)
          );
        }
      })
    )
  );

  const views = lazily(() =>
    require("../views.cjs").createViewRegistrar({
      window: vscode.window,
      surfaces,
      store
    })
  );
  const customEditors = lazily(() =>
    require("../custom/custom-editors.cjs").createCustomEditorRegistrar({
      destination: require("../custom/backups.cjs").backupDestination({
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
    require("../insets.cjs").createInsetKeeper({
      window: vscode.window,
      store,
      pages
    })
  );
  const commandCaller = lazily(() => {
    const { commands } = vscode;
    return generation.caller({
      real: /** @type {object} */ (commands),
      method: /** @type {Function} */ (commands?.executeCommand)
    });
  });
  const lookups = lazily(() =>
    require("../extensions/own.cjs").createExtensionLookups({
      extensions: /** @type {NonNullable<typeof vscode.extensions>} */ (vscode.extensions),
      generation,
      store,
      manifest,
      ownId
    })
  );

  /** The functions the live API answers in place of each namespace's own; those of `live/kept/` are read lazily. */
  function overridesByNamespace() {
    const window = withLazyMembers({
      target: {
        registerWebviewViewProvider: (/** @type {Parameters<import("../views.cjs").Register>} */ ...args) =>
          views.get().registerWebviewViewProvider(...args),
        registerCustomEditorProvider: (
          /** @type {Parameters<import("../custom/custom-editors.cjs").Register>} */ ...args
        ) => customEditors.get().register(...args),
        ...(vscode.window?.withProgress && {
          withProgress: require("../progress.cjs").createWithProgress({
            operations,
            currentScope: () => generation.currentScope(),
            generationOf: () => clock.get().tagFor(generation.currentScope()).generation,
            real: (/** @type {any[]} */ ...args) => vscode.window?.withProgress?.(...args)
          })
        }),
        ...store.escape({
          prefix: "api.window",
          functions: {
            /**
             * @param {any} editor
             * @param {...any} rest
             */
            createWebviewTextEditorInset: (editor, ...rest) => generation.adopt(insets.get().create(editor, ...rest))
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
              /** @param {...unknown} args */
              executeCommand(...args) {
                handles.noteCommand(args);
                // Required at the call, so it is the one the plan was noted in
                return commandCaller.get()(
                  ...require("../../companions/manifest/documented-ids.cjs").rewriteArguments(args)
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
          resolve: () => /** @type {Record<string, Record<string, unknown>>} */ (kept.namespaces)[name] ?? {}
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

  /** @param {import("../generation.cjs").Generation} built  Window first, so its cached wrapper carries the overrides */
  function wrapNamespaces(built) {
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

module.exports = { createLazyParts };
