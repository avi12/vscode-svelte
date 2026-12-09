// How serious a message is, which `notify` and an input box's validation show as VS Code does

/** The severities, which a notification and an input box's validation each have an icon for. */
export const Severity = {
  INFO: "info",
  WARNING: "warning",
  ERROR: "error"
} as const;

/** One of {@link Severity}'s values. */
export type Severity = (typeof Severity)[keyof typeof Severity];
