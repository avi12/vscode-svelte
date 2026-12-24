// What the server writes into a top-level class for the instance tracker (hot-core's `classes.rs`), read here alone

import type { Constructor } from "./instance-tracker.ts";

/** The key of the static method that gives an instance the public fields it lacks. */
export const FIELDS_METHOD = Symbol.for("vscode-svelte.fields");
/** The call that tells of an instance, first in the class's text; its last argument says if the class has `#private`. */
const TRACKING = /__vite_ssr_track__\([^()]*,\s*(?<hasPrivate>true|false)\)/u;

/** Whether a class declares `#private` members, which only what it constructs holds. */
export function hasPrivateMembers(type: Constructor) {
  const text = Function.prototype.toString.call(type);
  return TRACKING.exec(text)?.groups?.["hasPrivate"] === "true";
}

/** Gives an instance the public fields of `next` it lacks. An initializer that throws costs it a field, not the swap. */
export function fillFields({ instance, next }: { instance: object; next: Constructor }) {
  const fill: unknown = Object(next)[FIELDS_METHOD];
  const isFillable = typeof fill === "function" && Object.isExtensible(instance);
  if (!isFillable) {
    return;
  }

  try {
    fill.call(next, instance);
  } catch (error) {
    console.error(`A live instance of ${next.name} lacks a field of the new version`, error);
  }
}
