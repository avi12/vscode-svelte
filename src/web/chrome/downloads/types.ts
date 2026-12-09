import * as z from "zod";

import { HttpMethod } from "#web/core/http-method.ts";

/** Where a relative `filename` lies. */
export const DownloadLocation = {
  DOWNLOADS: "downloads",
  WORKSPACE: "workspace"
} as const;

/** One of `DownloadLocation`'s values. */
export type DownloadLocation = (typeof DownloadLocation)[keyof typeof DownloadLocation];

export const DownloadState = {
  IN_PROGRESS: "in_progress",
  INTERRUPTED: "interrupted",
  COMPLETE: "complete"
} as const;

/** One of `DownloadState`'s values. */
export type DownloadState = (typeof DownloadState)[keyof typeof DownloadState];

export const FilenameConflictAction = {
  UNIQUIFY: "uniquify",
  OVERWRITE: "overwrite",
  PROMPT: "prompt"
} as const;

/** One of `FilenameConflictAction`'s values. */
export type FilenameConflictAction = (typeof FilenameConflictAction)[keyof typeof FilenameConflictAction];

export const InterruptReason = {
  FILE_FAILED: "FILE_FAILED",
  NETWORK_FAILED: "NETWORK_FAILED",
  SERVER_FAILED: "SERVER_FAILED",
  SERVER_BAD_CONTENT: "SERVER_BAD_CONTENT",
  SERVER_UNAUTHORIZED: "SERVER_UNAUTHORIZED",
  SERVER_FORBIDDEN: "SERVER_FORBIDDEN",
  USER_CANCELED: "USER_CANCELED"
} as const;

/** One of `InterruptReason`'s values. */
export type InterruptReason = (typeof InterruptReason)[keyof typeof InterruptReason];

/** The protocols a download may be asked of. */
export const DATA_PROTOCOL = "data:";
const PROTOCOLS = new Set(["http:", "https:", DATA_PROTOCOL]);

export const downloadOptions = z.strictObject({
  url: z.string().refine(url => PROTOCOLS.has(URL.parse(url)?.protocol ?? ""), "only http, https and data URLs"),
  filename: z.string().optional(),
  conflictAction: z.enum(FilenameConflictAction).default(FilenameConflictAction.UNIQUIFY),
  saveAs: z.boolean().default(false),
  method: z.enum([HttpMethod.GET, HttpMethod.POST]).default(HttpMethod.GET),
  headers: z
    .array(
      z.strictObject({
        name: z.string(),
        value: z.string()
      })
    )
    .default([]),
  body: z.string().optional()
});

/** Chrome's `DownloadOptions`. */
export type DownloadOptions = z.input<typeof downloadOptions>;

/** Chrome's `DownloadItem`. */
export interface DownloadItem {
  id: number;
  url: string;
  finalUrl: string;
  /** The absolute path, empty until it is decided. */
  filename: string;
  mime: string;
  startTime: string;
  endTime?: string;
  state: DownloadState;
  paused: boolean;
  canResume: boolean;
  error?: InterruptReason;
  bytesReceived: number;
  /** -1 while unknown. */
  totalBytes: number;
  fileSize: number;
  exists: boolean;
}

/** The properties `onChanged` reports; not `bytesReceived`, as in Chrome. */
export const DELTA_KEYS = [
  "finalUrl",
  "filename",
  "mime",
  "endTime",
  "state",
  "paused",
  "canResume",
  "error",
  "totalBytes",
  "fileSize",
  "exists"
] as const satisfies readonly (keyof DownloadItem)[];

/** Chrome's `DownloadDelta`. */
export type DownloadDelta = { id: number } & {
  [Key in (typeof DELTA_KEYS)[number]]?: {
    previous?: DownloadItem[Key];
    current?: DownloadItem[Key];
  };
};

export const downloadQuery = z.strictObject({
  id: z.number().optional(),
  url: z.string().optional(),
  filename: z.string().optional(),
  state: z.enum(DownloadState).optional(),
  paused: z.boolean().optional(),
  query: z.array(z.string()).optional(),
  urlRegex: z.string().optional(),
  filenameRegex: z.string().optional(),
  startedBefore: z.string().optional(),
  startedAfter: z.string().optional(),
  orderBy: z.array(z.string()).optional(),
  limit: z.number().int().nonnegative().optional()
});

/** The part of Chrome's `DownloadQuery` supported. */
export type DownloadQuery = z.input<typeof downloadQuery>;
