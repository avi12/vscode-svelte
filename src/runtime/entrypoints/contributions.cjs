// @ts-check
// What the entrypoints need of the manifest: a registration VS Code never calls without its contribution or its
// activation event, and a menu or keybinding that runs a command nobody provides. Read while the entrypoints run, since
// only then are their definitions known
"use strict";

/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */

/**
 * Which contribution each registration kind names, and by which field. `key` is the place in `contributes`, a dotted
 * path, and `idField` the entry's own name for it.
 * @type {readonly { kind: Entrypoint["kind"], field: string, key: string, idField: string }[]}
 */
const NAMED_CONTRIBUTIONS = [
  {
    kind: "treeDataProvider",
    field: "viewId",
    key: "views",
    idField: "id"
  },
  {
    kind: "webviewViewProvider",
    field: "viewId",
    key: "views",
    idField: "id"
  },
  {
    kind: "customEditorProvider",
    field: "viewType",
    key: "customEditors",
    idField: "viewType"
  },
  {
    kind: "notebookSerializer",
    field: "notebookType",
    key: "notebooks",
    idField: "type"
  },
  {
    kind: "taskProvider",
    field: "type",
    key: "taskDefinitions",
    idField: "type"
  },
  {
    kind: "terminalProfileProvider",
    field: "id",
    key: "terminal.profiles",
    idField: "id"
  },
  {
    kind: "authenticationProvider",
    field: "id",
    key: "authentication",
    idField: "id"
  },
  {
    kind: "languageModelTool",
    field: "name",
    key: "languageModelTools",
    idField: "name"
  },
  {
    kind: "chatParticipant",
    field: "id",
    key: "chatParticipants",
    idField: "id"
  },
  {
    kind: "chatParticipant",
    field: "id",
    key: "chatAgents",
    idField: "id"
  },
  {
    kind: "debugAdapterDescriptorFactory",
    field: "debugType",
    key: "debuggers",
    idField: "type"
  },
  {
    kind: "debugConfigurationProvider",
    field: "debugType",
    key: "debuggers",
    idField: "type"
  },
  {
    kind: "mcpServerDefinitionProvider",
    field: "id",
    key: "mcpServerDefinitionProviders",
    idField: "id"
  },
  {
    kind: "languageModelChatProvider",
    field: "vendor",
    key: "languageModelChatProviders",
    idField: "vendor"
  },
  {
    kind: "rendererMessaging",
    field: "rendererId",
    key: "notebookRenderer",
    idField: "id"
  }
];

/**
 * The kinds whose `command` field names a command they register.
 * @type {readonly Entrypoint["kind"][]}
 */
const COMMAND_KINDS = ["command", "textEditorCommand", "terminal", "quickPick", "inputBox"];

/**
 * The activation events VS Code does not generate, which a registration kind is never called without.
 * @type {readonly { kind: Entrypoint["kind"], field: string | undefined, event: (value: string) => string }[]}
 */
const MANUAL_ACTIVATIONS = [
  {
    kind: "webviewPanelSerializer",
    field: "viewType",
    event: value => `onWebviewPanel:${value}`
  },
  {
    kind: "uriHandler",
    field: undefined,
    event: () => "onUri"
  },
  {
    kind: "fileSystemProvider",
    field: "scheme",
    event: value => `onFileSystem:${value}`
  },
  {
    kind: "notebookSerializer",
    field: "notebookType",
    event: value => `onNotebook:${value}`
  },
  {
    kind: "terminalProfileProvider",
    field: "id",
    event: value => `onTerminalProfile:${value}`
  },
  {
    kind: "languageModelTool",
    field: "name",
    event: value => `onLanguageModelTool:${value}`
  }
];

/**
 * The entries at `key` of `contributes`, a dotted path: a list, or lists by name as `views` holds them.
 * @param {{ contributes: object, key: string }} parts
 * @returns {Record<string, unknown>[]}
 */
function entriesAt({ contributes, key }) {
  /** @type {unknown} */
  let found = contributes;
  for (const step of key.split(".")) {
    found = Object(found)[step];
  }

  const lists = Array.isArray(found) ? [found] : Object.values(Object(found));
  return lists.flat().map(entry => Object(entry));
}

/**
 * The text of `field` of every definition of `kind`.
 * @param {{ definitions: readonly object[], kind: string, field: string }} parts
 */
function valuesOf({ definitions, kind, field }) {
  return definitions.flatMap(definition => {
    const value = Object(definition)[field];
    const isNamed = Object(definition).kind === kind && typeof value === "string";
    return isNamed ? [value] : [];
  });
}

/** @typedef {{ contributes: Record<string, any>, activationEvents: string[], definitions: readonly object[] }} Reading */

/**
 * A registration whose contribution is missing.
 * @param {Reading} reading
 */
function missingContributions({ contributes, definitions }) {
  // A kind may name one of several keys (chat participants): it is offered when any of them holds it
  const groups = Map.groupBy(NAMED_CONTRIBUTIONS, ({ kind, field }) => `${kind}|${field}`);
  return [...groups.values()].flatMap(group => {
    const [first] = group;
    const contributed = new Set(
      group.flatMap(({ key, idField }) =>
        entriesAt({
          contributes,
          key
        }).map(entry => entry[idField])
      )
    );
    const where = group.map(({ key }) => `contributes.${key}`).join(" or ");
    return valuesOf({
      definitions,
      kind: first?.kind ?? "",
      field: first?.field ?? ""
    })
      .filter(value => !contributed.has(value))
      .map(value => `${first?.kind} "${value}" is not in ${where}, so VS Code never offers it`);
  });
}

/**
 * A registration whose activation event is missing.
 * @param {Reading} reading
 */
function missingActivations({ activationEvents, definitions }) {
  return MANUAL_ACTIVATIONS.flatMap(({ kind, field, event }) => {
    const values =
      field === undefined
        ? definitions.filter(definition => Object(definition).kind === kind).map(() => "")
        : valuesOf({
            definitions,
            kind,
            field
          });
    return values
      .filter(value => !activationEvents.includes(event(value)))
      .map(value => `${kind} needs "${event(value)}" in activationEvents: VS Code does not generate it`);
  });
}

/**
 * A menu or keybinding that runs one of the extension's own commands that nothing provides. Any other command may be
 * VS Code's or another extension's, so it is not judged.
 * @param {Reading} reading
 */
function strayCommands({ contributes, definitions }) {
  const commands = new Set(
    entriesAt({
      contributes,
      key: "commands"
    }).map(({ command }) => command)
  );
  const registered = new Set(
    COMMAND_KINDS.flatMap(kind =>
      valuesOf({
        definitions,
        kind,
        field: "command"
      })
    )
  );
  const prefix = String([...commands][0] ?? "").split(".")[0] ?? "";
  const referrals = [
    ...Object.entries(Object(contributes["menus"])).flatMap(([menu, items]) =>
      [items].flat().map(item => ({
        where: `menu ${menu}`,
        command: Object(item).command
      }))
    ),
    ...entriesAt({
      contributes,
      key: "keybindings"
    }).map(({ command }) => ({
      where: "a keybinding",
      command
    }))
  ];
  return referrals
    .filter(({ command }) => prefix !== "" && String(command).startsWith(`${prefix}.`))
    .filter(({ command }) => !commands.has(command) && !registered.has(command))
    .map(
      ({ where, command }) =>
        `${where} runs "${command}", which is not in contributes.commands and no command entrypoint registers`
    );
}

/**
 * The manifest's problems with what `definitions` register.
 * @param {{ manifest: unknown, definitions: readonly object[] }} parts `manifest` is `package.json`, parsed.
 * @returns {string[]} One line each
 */
function checkContributions({ manifest, definitions }) {
  const { contributes = {}, activationEvents = [] } = Object(manifest);
  const reading = {
    contributes,
    activationEvents,
    definitions
  };
  return [...missingContributions(reading), ...missingActivations(reading), ...strayCommands(reading)];
}

module.exports = {
  checkContributions,
  entriesAt
};
