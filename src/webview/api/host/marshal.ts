// Turns what VS Code gives into plain data a page can take, and what a page sends back into VS Code's classes.
// Value classes (`Uri`, `Position`, `Range`, `Selection`, `Location`) become tagged plain objects; other class
// instances become handles; functions are dropped, since a callback cannot cross
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import {
  DTO_TYPE,
  isHandleDto,
  isLocationDto,
  isPositionDto,
  isRangeDto,
  isSelectionDto,
  isUriDto,
  TAG_KEY
} from "#webview/api/dto.ts";
import { isCallable as isFunction, isObject, isPlain } from "#webview/api/guards.ts";

import type { HandleStore } from "./handles.ts";

/** What a `Uri` is made of. */
interface UriParts {
  scheme: string;
  authority: string;
  path: string;
  query: string;
  fragment: string;
}

interface PositionLike {
  line: number;
  character: number;
}

interface RangeLike {
  start: PositionLike;
  end: PositionLike;
}

interface SelectionLike {
  anchor: PositionLike;
  active: PositionLike;
}

interface LocationLike {
  uri: UriParts;
  range: RangeLike;
}

/**
 * How the marshalling meets the value classes of the `vscode` module: the real module's are wrapped by
 * `valueClassesOf`, and a test passes its own. Making a value takes plain parts, so no class constructor is typed here.
 */
export interface ValueClasses {
  uri(parts: UriParts): UriParts;
  position(line: number, character: number): PositionLike;
  range(start: PositionLike, end: PositionLike): RangeLike;
  selection(anchor: PositionLike, active: PositionLike): SelectionLike;
  location(uri: UriParts, range: RangeLike): LocationLike;
  isPosition(value: object): value is PositionLike;
  isRange(value: object): value is RangeLike;
  isSelection(value: object): value is SelectionLike;
  isLocation(value: object): value is LocationLike;
}

/** What marshalling needs. */
interface Marshalling {
  classes: ValueClasses;
  store: HandleStore;
  scope: string;
}

const isUri = createGuard(
  z.looseObject({
    scheme: z.string(),
    authority: z.string(),
    path: z.string(),
    query: z.string(),
    fragment: z.string(),
    fsPath: z.string(),
    with: z.function()
  })
);

function uriDto({ scheme, authority, path, query, fragment }: UriParts) {
  return {
    [TAG_KEY]: DTO_TYPE.URI,
    scheme,
    authority,
    path,
    query,
    fragment
  };
}

function bare({ line, character }: PositionLike) {
  return {
    line,
    character
  };
}

function rangeDto({ start, end }: RangeLike) {
  return {
    [TAG_KEY]: DTO_TYPE.RANGE,
    start: bare(start),
    end: bare(end)
  };
}

/** The tagged data of a `Selection`, `Range`, `Position` or `Location`, or `undefined` for any other value. */
function valueClassDto({ value, classes }: { value: object; classes: ValueClasses }) {
  // A `Selection` is a `Range`, so it is asked first
  if (classes.isSelection(value)) {
    return {
      [TAG_KEY]: DTO_TYPE.SELECTION,
      anchor: bare(value.anchor),
      active: bare(value.active)
    };
  }

  if (classes.isRange(value)) {
    return rangeDto(value);
  }

  if (classes.isPosition(value)) {
    return {
      [TAG_KEY]: DTO_TYPE.POSITION,
      ...bare(value)
    };
  }

  if (classes.isLocation(value)) {
    return {
      [TAG_KEY]: DTO_TYPE.LOCATION,
      uri: uriDto(value.uri),
      range: rangeDto(value.range)
    };
  }

  return undefined;
}

/** Plain data for `value`, or a handle in the scope for a live object. */
export function toWire({ value, ...marshalling }: Marshalling & { value: unknown }) {
  if (value === null) {
    return null;
  }

  if (value === undefined || isFunction(value)) {
    return undefined;
  }

  const { classes, store, scope } = marshalling;
  if (Array.isArray(value)) {
    const items: unknown[] = value.map(item =>
      toWire({
        ...marshalling,
        value: item
      })
    );
    return items;
  }

  if (!isObject(value)) {
    return value;
  }

  if (isUri(value)) {
    return uriDto(value);
  }

  const dto = valueClassDto({
    value,
    classes
  });
  if (dto !== undefined) {
    return dto;
  }

  if (value instanceof Uint8Array || value instanceof Date) {
    return value;
  }

  if (isPlain(value)) {
    const fields: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value)) {
      if (!isFunction(member)) {
        fields[key] = toWire({
          ...marshalling,
          value: member
        });
      }
    }

    return fields;
  }

  return store.mint({
    scope,
    object: value
  });
}

/** VS Code's value for what a page sent: classes for the tagged data, live objects for handles. */
export function fromWire({ value, ...marshalling }: Marshalling & { value: unknown }) {
  const { classes, store, scope } = marshalling;
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      items.push(
        fromWire({
          ...marshalling,
          value: item
        })
      );
    }

    return items;
  }

  if (isUriDto(value)) {
    return classes.uri(value);
  }

  if (isPositionDto(value)) {
    return classes.position(value.line, value.character);
  }

  if (isRangeDto(value)) {
    return rangeOf({
      classes,
      range: value
    });
  }

  if (isSelectionDto(value)) {
    return classes.selection(
      classes.position(value.anchor.line, value.anchor.character),
      classes.position(value.active.line, value.active.character)
    );
  }

  if (isLocationDto(value)) {
    return classes.location(
      classes.uri(value.uri),
      rangeOf({
        classes,
        range: value.range
      })
    );
  }

  if (isHandleDto(value)) {
    const object = store.resolve({
      scope,
      handle: value.handle
    });
    if (object === undefined) {
      throw new Error("The handle was released");
    }

    return object;
  }

  if (isPlain(value)) {
    const fields: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value)) {
      fields[key] = fromWire({
        ...marshalling,
        value: member
      });
    }

    return fields;
  }

  return value;
}

function rangeOf({ classes, range: { start, end } }: { classes: ValueClasses; range: RangeLike }) {
  return classes.range(classes.position(start.line, start.character), classes.position(end.line, end.character));
}
