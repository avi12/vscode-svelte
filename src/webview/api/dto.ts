// The plain data VS Code's value classes cross the bridge as: a class instance never travels, its fields do
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

/** The key that tells a page's plain object from a class instance it stands for. */
export const TAG_KEY = "$vscode";

/** The value classes the bridge turns into plain data and back; the closed set the tag names. */
export const DTO_TYPE = {
  URI: "Uri",
  POSITION: "Position",
  RANGE: "Range",
  SELECTION: "Selection",
  LOCATION: "Location",
  HANDLE: "Handle"
} as const;

/** One of {@link DTO_TYPE}'s names. */
export type DtoType = (typeof DTO_TYPE)[keyof typeof DTO_TYPE];

export const uriDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.URI),
  scheme: z.string(),
  authority: z.string(),
  path: z.string(),
  query: z.string(),
  fragment: z.string()
});

export const positionDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.POSITION),
  line: z.int(),
  character: z.int()
});

const bareDtoSchema = z.object({
  line: z.int(),
  character: z.int()
});

export const rangeDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.RANGE),
  start: bareDtoSchema,
  end: bareDtoSchema
});

export const selectionDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.SELECTION),
  anchor: bareDtoSchema,
  active: bareDtoSchema
});

export const locationDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.LOCATION),
  uri: uriDtoSchema,
  range: rangeDtoSchema
});

/** A live object the host keeps for the page: only its opaque id and its type's name cross. */
export const handleDtoSchema = z.object({
  [TAG_KEY]: z.literal(DTO_TYPE.HANDLE),
  handle: z.string(),
  type: z.string()
});

/** A `Uri` as plain data. */
export type UriDto = z.infer<typeof uriDtoSchema>;
/** A `Position` as plain data. */
export type PositionDto = z.infer<typeof positionDtoSchema>;
/** A `Range` as plain data. */
export type RangeDto = z.infer<typeof rangeDtoSchema>;
/** A `Selection` as plain data. */
export type SelectionDto = z.infer<typeof selectionDtoSchema>;
/** A `Location` as plain data. */
export type LocationDto = z.infer<typeof locationDtoSchema>;
/** A reference to a live object in the host. */
export type HandleDto = z.infer<typeof handleDtoSchema>;

export const isUriDto = createGuard(uriDtoSchema);
export const isPositionDto = createGuard(positionDtoSchema);
export const isRangeDto = createGuard(rangeDtoSchema);
export const isSelectionDto = createGuard(selectionDtoSchema);
export const isLocationDto = createGuard(locationDtoSchema);
export const isHandleDto = createGuard(handleDtoSchema);
