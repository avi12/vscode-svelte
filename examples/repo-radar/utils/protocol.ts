import { createGuard } from "vscode-svelte/guard";
import * as z from "zod/mini";

import { MESSAGE } from "./messages.ts";

/** The names of GitHub's fields that are read. */
export const FIELD = {
  NAME: "full_name",
  STARS: "stargazers_count",
  OPEN_ISSUES: "open_issues_count",
  AVATAR: "avatar_url"
} as const;

const repositorySchema = z.object({
  [FIELD.NAME]: z.string(),
  [FIELD.STARS]: z.number(),
  [FIELD.OPEN_ISSUES]: z.number(),
  owner: z.object({
    [FIELD.AVATAR]: z.string()
  })
});

/** Guards what the GitHub API answers. */
export const isRepository = createGuard(repositorySchema);

/** What the page shows of a repository. */
export type Repository = z.infer<typeof repositorySchema>;

const hostMessageSchema = z.object({
  type: z.literal(MESSAGE.STATE),
  repository: z.optional(repositorySchema)
});

const pageMessageSchema = z.object({ type: z.literal(MESSAGE.REQUEST_STATE) });

/** A message the host sends. */
export type HostMessage = z.infer<typeof hostMessageSchema>;

/** A message the page sends. */
export type PageMessage = z.infer<typeof pageMessageSchema>;

/** Guards what the host sends. */
export const isHostMessage = createGuard(hostMessageSchema);

/** Guards what the page sends. */
export const isPageMessage = createGuard(pageMessageSchema);
