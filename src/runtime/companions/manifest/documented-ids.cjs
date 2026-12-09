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

/** The commands that take the id, by what they ask for; `vscode-dev` rewrites the links to them in what it copies. */
const ID_COMMANDS = {
  walkthroughs: [WALKTHROUGH_COMMAND],
  settings: [...SETTINGS_COMMANDS]
};
/** A `command:` link with a query, as Markdown and HTML write one. */
const COMMAND_LINK = /command:([\w.-]+)\?([^\s)"'<>\]`\\]+)/gu;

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

/**
 * The command and arguments of a `command:` link that takes the id; nothing for any other.
 * @param {string} link
 * @returns {unknown[] | undefined}
 */
function readLink(link) {
  const [, command = "", query = ""] = new RegExp(`^${COMMAND_LINK.source}$`, "u").exec(link) ?? [];
  const isTaking = command === WALKTHROUGH_COMMAND || SETTINGS_COMMANDS.has(command);
  if (!isTaking) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(decodeURIComponent(query));
    return [command, ...(Array.isArray(parsed) ? parsed : [parsed])];
  } catch {
    // Not what VS Code reads either
    return undefined;
  }
}

/** @param {string} link */
function rewriteLink(link) {
  const read = readLink(link);
  if (!read) {
    return link;
  }

  const rewritten = rewriteArguments(read);
  const isSame = JSON.stringify(rewritten) === JSON.stringify(read);
  if (isSame) {
    return link;
  }

  const [command, ...args] = rewritten;
  return `command:${command}?${encodeURIComponent(JSON.stringify(args))}`;
}

/**
 * `text` with each link that names the extension sent to another command, its arguments left as written.
 * @param {{ text: string, aliasOf: (command: string) => string }} parts
 */
function aliasLinks({ text, aliasOf }) {
  return text.replaceAll(COMMAND_LINK, (link, command, query) =>
    rewriteLink(link) === link ? link : `command:${aliasOf(command)}?${query}`
  );
}

/** `text`, Markdown or HTML, with the companions' ids in its links. @param {string} text */
function rewriteLinks(text) {
  return text.replaceAll(COMMAND_LINK, rewriteLink);
}

module.exports = {
  ID_COMMANDS,
  aliasLinks,
  readLink,
  rewriteLinks,
  noteCompanions,
  rewriteArguments
};
