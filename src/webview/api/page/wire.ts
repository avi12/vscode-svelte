import { isHandleDto } from "#webview/api/dto.ts";
import type { HandleDto } from "#webview/api/dto.ts";
// The page's end of the marshalling: handles in the host's answers become objects that call back, and those objects
// become their handles again where the page passes them on
import { isObject, isPlain } from "#webview/api/guards.ts";

/** What makes a page object of a handle the host sent. */
export interface Revival {
  makeHandle(dto: HandleDto): object;
}

const handleOf = new WeakMap<object, HandleDto>();

/** Remembers which handle a page object stands for, so passing it on sends the handle. */
export function rememberHandle({ object, dto }: { object: object; dto: HandleDto }) {
  handleOf.set(object, dto);
}

/** Turns the host's data into what the page uses: every handle becomes an object. */
export function revive({ value, ...revival }: Revival & { value: unknown }) {
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      items.push(
        revive({
          ...revival,
          value: item
        })
      );
    }

    return items;
  }

  if (isHandleDto(value)) {
    return revival.makeHandle(value);
  }

  if (!isPlain(value)) {
    return value;
  }

  const fields: Record<string, unknown> = {};
  for (const [key, member] of Object.entries(value)) {
    fields[key] = revive({
      ...revival,
      value: member
    });
  }

  return fields;
}

/** Turns what the page passes into data: a handle's object becomes its handle. */
export function encode(value: unknown) {
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      items.push(encode(item));
    }

    return items;
  }

  if (!isObject(value)) {
    return value;
  }

  const dto = handleOf.get(value);
  if (dto !== undefined) {
    return dto;
  }

  if (!isPlain(value)) {
    return value;
  }

  const fields: Record<string, unknown> = {};
  for (const [key, member] of Object.entries(value)) {
    fields[key] = encode(member);
  }

  return fields;
}
