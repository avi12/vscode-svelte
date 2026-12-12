// The identifiers package.json contributes, which the host modules name through these constants only

/** The commands of `contributes.commands`. */
export const COMMAND = {
  OPEN_AGENT: "terminalLab.openAgent",
  SEND_SELECTION: "terminalLab.sendSelection"
} as const;

/** The settings section of `contributes.configuration`. */
export const SECTION = "terminalLab";
