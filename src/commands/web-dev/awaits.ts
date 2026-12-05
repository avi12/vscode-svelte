// Rewrites a host module's `await`s for the web runner, which carries the scope of the awaiting code over them
import { parseAst } from "vite";
import * as z from "zod/mini";

import { AWAIT_HOOKS } from "#runtime/web/protocol.cjs";

/** The words around which the parser is run for a function's body, which a top-level `return` or `await` is part of. */
const WRAP_START = "async()=>{";
const WRAP_END = "\n}";

const awaitSchema = z.object({
  type: z.literal("AwaitExpression"),
  start: z.number(),
  end: z.number()
});

function insertions(program: unknown) {
  const found: {
    at: number;
    text: string;
  }[] = [];
  const pending = [program];
  while (pending.length > 0) {
    const node = pending.pop();
    if (typeof node !== "object" || node === null) {
      continue;
    }

    const awaited = awaitSchema.safeParse(node);
    if (awaited.success) {
      found.push(
        {
          at: awaited.data.start,
          text: `${AWAIT_HOOKS.RESUME}(${AWAIT_HOOKS.PAUSE}(),`
        },
        {
          at: awaited.data.end,
          text: ")"
        }
      );
    }

    pending.push(...Object.values(node));
  }

  return found.sort((one, other) => other.at - one.at);
}

/** `code`, the body of an async function, with each `await` wrapped; no line moves. */
export function keepScopeOverAwaits(code: string) {
  const wrapped = `${WRAP_START}${code}${WRAP_END}`;
  let rewritten = wrapped;
  for (const { at, text } of insertions(parseAst(wrapped))) {
    rewritten = `${rewritten.slice(0, at)}${text}${rewritten.slice(at)}`;
  }

  return rewritten.slice(WRAP_START.length, -WRAP_END.length);
}
