// The gutter entrypoints: icons beside lines, a column of text before them, and colour squares with a picker
import type { defineColors } from "./colors.ts";
import type { defineGutterText } from "./gutter-text.ts";
import type { defineMarkers } from "./markers.ts";

export * from "./colors.ts";
export * from "./gutter-text.ts";
export * from "./markers.ts";
export type * from "#entrypoint/icons/icon.ts";

/** What a function of the gutter modules makes. */
export type GutterEntrypoint = ReturnType<typeof defineMarkers | typeof defineGutterText | typeof defineColors>;
