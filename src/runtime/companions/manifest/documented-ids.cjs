// @ts-check
// Under dev, what the extension contributes belongs to its companions. Commands that take the extension's id, as the
// docs write them, are given the companion that holds what they ask for
"use strict";

/** Each command that takes the id, with the contribution point it asks about. */
const WALKTHROUGH_COMMAND = "workbench.action.openWalkthrough";
const SETTINGS_COMMANDS = new Set([
  "workbench.action.openSettings",
  "workbench.action.openSettings2",
  "workbench.action.openGlobalSettings",
  "workbench.action.openWorkspaceSettings",
  "workbench.action.openFolderSettings",
  "workbench.action.openRemoteSettings"
]);
const ContributionPoint = /** @type {const} */ ({
  WALKTHROUGHS: "walkthroughs",
  SETTINGS: "configuration"
});
const SETTINGS_FILTER = /@ext:([^\s]+)/gu;
const ID_SEPARATOR = "#";

/** The extension's id and the companion of each contribution point, as the last plan has them. */
let own = "";
/** @type {Map<string, string>} */
let holders = new Map();

/** @param {{ id?: string, extensions?: { id: string, kinds?: string[] }[] }} given The extension's id and its companions */
function noteCompanions({ id = "", extensions = [] }) {
  own = id.toLowerCase();
  holders = new Map(extensions.flatMap(({ id, kinds = [] }) => kinds.map(kind => /** @type {const} */ ([kind, id]))));
}

/** @param {{ id: string, kind: string }} given */
function companionOf({ id, kind }) {
  return id.toLowerCase() === own ? (holders.get(kind) ?? id) : id;
}

/** `publisher.name#walkthrough#step` with the companion's id. @param {string} category */
function walkthrough(category) {
  const [id = "", ...rest] = category.split(ID_SEPARATOR);
  if (rest.length === 0) {
    return category;
  }

  const companion = companionOf({
    id,
    kind: ContributionPoint.WALKTHROUGHS
  });
  return [companion, ...rest].join(ID_SEPARATOR);
}

/** @param {string} query */
function settingsQuery(query) {
  return query.replaceAll(SETTINGS_FILTER, (_filter, list) => {
    const ids = String(list)
      .split(",")
      .map(id =>
        companionOf({
          id,
          kind: ContributionPoint.SETTINGS
        })
      );
    return `@ext:${ids.join(",")}`;
  });
}

/**
 * The arguments of `executeCommand`, the command first, as VS Code is to get them under dev.
 * @param {unknown[]} args
 * @returns {unknown[]}
 */
function rewriteArguments(args) {
  const [command, first, ...rest] = args;
  const isWalkthrough = command === WALKTHROUGH_COMMAND;
  const isSettings = typeof command === "string" && SETTINGS_COMMANDS.has(command);
  if (!isWalkthrough && !isSettings) {
    return args;
  }

  const rewrite = isWalkthrough ? walkthrough : settingsQuery;
  const field = isWalkthrough ? "category" : "query";
  if (typeof first === "string") {
    return [command, rewrite(first), ...rest];
  }

  const value = Object(first)[field];
  return typeof value === "string"
    ? [
        command,
        {
          ...Object(first),
          [field]: rewrite(value)
        },
        ...rest
      ]
    : args;
}

module.exports = {
  noteCompanions,
  rewriteArguments
};
