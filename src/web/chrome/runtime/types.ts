export const OnInstalledReason = {
  INSTALL: "install",
  UPDATE: "update"
} as const;

/** One of `OnInstalledReason`'s values. */
export type OnInstalledReason = (typeof OnInstalledReason)[keyof typeof OnInstalledReason];

/** What `onInstalled` hands over. */
export interface InstalledDetails {
  reason: OnInstalledReason;
  previousVersion?: string;
}

/** Who sent a message. */
export interface MessageSender {
  id: string;
}
