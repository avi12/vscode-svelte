// What a custom document or editor lookup answers, so only the provider VS Code calls throws.

import type { Uri } from "vscode";

/** Why a lookup found nothing. */
export const Missing = Object.freeze({
  DOCUMENT: "no-document",
  EDITOR: "no-editor"
} as const);

type MissingReason = (typeof Missing)[keyof typeof Missing];
interface Failure {
  reason: MissingReason;
  uri: Uri;
}
/** A lookup's value, or why there is none. */
export type Outcome<T> =
  | {
      ok: true;
      value: T;
    }
  | {
      ok: false;
      error: Failure;
    };

/** A lookup that found its value. */
export function found<T>(value: T) {
  return {
    ok: true as const,
    value
  };
}

/** A lookup that found nothing. */
export function missing(error: Failure) {
  return {
    ok: false as const,
    error
  };
}

/** What the message of an error says about a failure. */
export function describe({ reason, uri }: Failure) {
  return reason === Missing.DOCUMENT
    ? `No custom document is open for ${uri}`
    : `The extension's new version has no editor for ${uri} yet`;
}

/** The adapter edge: VS Code expects a provider to throw, so this is where a failure becomes one. */
export function orThrow<T>(outcome: Outcome<T>) {
  if (!outcome.ok) {
    throw new Error(describe(outcome.error));
  }

  return outcome.value;
}
