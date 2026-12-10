// What the entrypoints need of the manifest: a registration VS Code never calls without its contribution or its
// activation event, and a menu or keybinding that runs a command nobody provides. Read while the entrypoints run, since
// only then are their definitions known

import type { Entrypoint } from "#entrypoint/define.ts";
import { contributesOf } from "#runtime/shared/zod/manifest.ts";
import { isString, itemsOf, membersOf } from "#runtime/shared/zod/shapes.ts";

/**
 * Which contribution each registration kind names, and by which field. `key` is the place in `contributes`, a dotted
 * path, and `idField` the entry's own name for it.
 */
const NAMED_CONTRIBUTIONS: readonly {
  kind: Entrypoint["kind"];
  field: string;
  key: string;
  idField: string;
}[] = [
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

/** The kinds whose `command` field names a command they register. */
const COMMAND_KINDS: readonly Entrypoint["kind"][] = [
  "command",
  "textEditorCommand",
  "terminal",
  "quickPick",
  "inputBox"
];

/** The activation events VS Code does not generate, which a registration kind is never called without. */
const MANUAL_ACTIVATIONS: readonly {
  kind: Entrypoint["kind"];
  field: string | undefined;
  event: (value: string) => string;
}[] = [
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

/** The entries at `key` of `contributes`, a dotted path: a list, or lists by name as `views` holds them. */
export function entriesAt({ contributes, key }: { contributes: object; key: string }) {
  let found: unknown = contributes;
  for (const step of key.split(".")) {
    found = membersOf(found)[step];
  }

  const lists = Array.isArray(found) ? [found] : Object.values(membersOf(found));
  return lists.flat().map(membersOf);
}

/** The text of `field` of every definition of `kind`. */
function valuesOf({ definitions, kind, field }: { definitions: readonly object[]; kind: string; field: string }) {
  return definitions.flatMap(definition => {
    const value = membersOf(definition)[field];
    const isNamed = membersOf(definition)["kind"] === kind && typeof value === "string";
    return isNamed ? [value] : [];
  });
}

interface Reading {
  contributes: Readonly<Record<PropertyKey, unknown>>;
  activationEvents: string[];
  definitions: readonly object[];
}

/** A registration whose contribution is missing. */
function missingContributions({ contributes, definitions }: Reading) {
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

/** A registration whose activation event is missing. */
function missingActivations({ activationEvents, definitions }: Reading) {
  return MANUAL_ACTIVATIONS.flatMap(({ kind, field, event }) => {
    const values =
      field === undefined
        ? definitions.filter(definition => membersOf(definition)["kind"] === kind).map(() => "")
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
 */
function strayCommands({ contributes, definitions }: Reading) {
  const commands = new Set(
    entriesAt({
      contributes,
      key: "commands"
    }).map(entry => entry["command"])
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
    ...Object.entries(membersOf(contributes["menus"])).flatMap(([menu, items]) =>
      [items].flat().map(item => ({
        where: `menu ${menu}`,
        command: membersOf(item)["command"]
      }))
    ),
    ...entriesAt({
      contributes,
      key: "keybindings"
    }).map(entry => ({
      where: "a keybinding",
      command: entry["command"]
    }))
  ];
  return referrals
    .filter(({ command }) => prefix !== "" && String(command).startsWith(`${prefix}.`))
    .filter(({ command }) => !commands.has(command) && !registered.has(String(command)))
    .map(
      ({ where, command }) =>
        `${where} runs "${command}", which is not in contributes.commands and no command entrypoint registers`
    );
}

/**
 * The manifest's problems with what `definitions` register.
 * @param parts - `manifest` is `package.json`, parsed.
 * @returns One line each
 */
export function checkContributions({ manifest, definitions }: { manifest: unknown; definitions: readonly object[] }) {
  const reading = {
    contributes: contributesOf(manifest),
    activationEvents: itemsOf(membersOf(manifest)["activationEvents"]).filter(isString),
    definitions
  };
  return [...missingContributions(reading), ...missingActivations(reading), ...strayCommands(reading)];
}
