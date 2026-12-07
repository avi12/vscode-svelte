import { BADGE, countBadges } from "./badges.ts";

const HEX_BYTE = 2;
const ID_LENGTH = 8;

// Top-level `await`, which an extension whose `main` is `.mjs` may use
const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(BADGE)));

/** What other extensions get from `extensions.getExtension(id).exports`. */
export const api = {
  /** Changes whenever the list of badges does, so a caller can tell that its cache is old. */
  catalogId: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(HEX_BYTE, "0"))
    .join("")
    .slice(0, ID_LENGTH),
  countBadges
};

/** The type of the public API. */
export type BadgesApi = typeof api;
