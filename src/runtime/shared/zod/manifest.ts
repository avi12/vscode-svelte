// What is read of an extension's description and manifest, which another version of VS Code or a half-edited
// `package.json` may fill in differently
import { lazyGuard } from "./guard.ts";
import { itemsOf, membersOf } from "./shapes.ts";

/** What is read of the context VS Code activated an extension with. */
const isDescribed = lazyGuard(z =>
  z.object({
    extension: z.object({
      id: z.optional(z.string()),
      packageJSON: z.optional(z.unknown())
    })
  })
);

/** An entry of `contributes.chatSessions`. */
const isChatSession = lazyGuard(z =>
  z.looseObject({
    type: z.string(),
    displayName: z.optional(z.string())
  })
);

/** The context's `extension`, if it has one. */
export function extensionOf(context: unknown) {
  return isDescribed(context) ? context.extension : undefined;
}

/** The `contributes` of a `package.json`. */
export function contributesOf(packageJson: unknown) {
  return membersOf(membersOf(packageJson)["contributes"]);
}

/** The chat session types that `contributes` names. */
export function chatSessionsOf(contributes: unknown) {
  return itemsOf(membersOf(contributes)["chatSessions"]).filter(isChatSession);
}
