// The identifiers package.json contributes, and those the code alone registers

/** The commands of `contributes.commands`. */
export const COMMAND = {
  OPEN_TERMINAL: "platformApis.openTerminal",
  TAKE_SNAPSHOT: "platformApis.takeSnapshot",
  ADD_NOTE: "platformApis.addNote",
  DELETE_THREAD: "platformApis.deleteThread",
  TRY_TOOL: "platformApis.tryTool",
  STORE_TOKEN: "platformApis.storeToken",
  FORGET_TOKEN: "platformApis.forgetToken"
} as const;

/** The type of `contributes.taskDefinitions`. */
export const TASK_TYPE = "platformApisChecks";

/** The participant of `contributes.chatParticipants`, and its command. */
export const CHAT = {
  PARTICIPANT: "platformApis.checks",
  RUN_COMMAND: "run"
} as const;

/** The tool of `contributes.languageModelTools`. */
export const CHECK_TOOL = "platformApis_evaluateCheck";

export const TEST_CONTROLLER = "platformApis.tests";

export const SOURCE_CONTROL = "platformApis.snapshots";

/** The URI scheme under which source control serves the snapshot of a file. */
export const SNAPSHOT_SCHEME = "platform-apis-snapshot";

/** The comment controller, as the comment menus' `when` clauses name it. */
export const COMMENT_CONTROLLER = "platformApis.notes";

export const TOKEN_ITEM = "platformApis.tokenItem";
