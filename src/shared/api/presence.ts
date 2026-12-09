import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

import { Kind } from "./types.generated.ts";
import type { Member } from "./types.generated.ts";

const CALLABLE_KINDS: readonly string[] = [Kind.FUNCTION, Kind.EVENT];

/**
 * The schema of a namespace object that has the member: a function for a function or an event, any present key for a
 * value. Members a newer VS Code adds are checked with this, so code never tests a member's type by hand.
 */
function presenceSchema(member: Member) {
  if (CALLABLE_KINDS.includes(member.kind)) {
    return z.looseObject({ [member.name]: z.function() });
  }

  return z.looseObject({}).refine(value => member.name in value);
}

/** A type guard for "this namespace object has the member", built from the generated table's row */
export function createPresenceGuard(member: Member) {
  return createGuard(presenceSchema(member));
}
