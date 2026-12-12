// How the gutter entrypoints register: icons, a text column and colour squares; each is disposed with its context, so
// a hot swap registers it anew
import type { GutterEntrypoint } from "#entrypoint/gutter/index.ts";
import type { Register } from "#runtime/entrypoints/registrations.ts";

import { colors } from "./colors.ts";
import { gutterText } from "./gutter-text.ts";
import { markers } from "./markers.ts";

export const GUTTER_REGISTRATIONS: { [Kind in GutterEntrypoint["kind"]]: Register<Kind> } = {
  markers,
  gutterText,
  colors
};
