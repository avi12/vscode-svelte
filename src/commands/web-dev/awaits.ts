// Rewrites where a host module suspends (`await`, `yield`, `for await`) for the web runner, which carries the scope of
// the suspending code over it
import { parseAst } from "vite";
import * as z from "zod/mini";

import { AWAIT_HOOKS } from "#runtime/web/protocol.cjs";

/** The words around which the parser is run for a function's body, which a top-level `return` or `await` is part of. */
const WRAP_START = "async()=>{";
const WRAP_END = "\n}";
/** What names the scopes kept for one `for await` loop, followed by its position. */
const LOOP_SCOPES = "__vscode_svelte_scopes_";

const spanSchema = z.object({
  type: z.string(),
  start: z.number(),
  end: z.number()
});
const SUSPENDING = new Set(["AwaitExpression", "YieldExpression"]);
const loopSchema = z.object({
  type: z.literal("ForOfStatement"),
  await: z.literal(true),
  body: spanSchema
});
const labelSchema = z.object({
  type: z.literal("LabeledStatement"),
  body: z.unknown()
});

interface Insertion {
  at: number;
  text: string;
}

function resume(scopes: string) {
  return `${AWAIT_HOOKS.RESUME}(${scopes});`;
}

/** The scopes are kept around the whole statement, labels included, and put back as each iteration and the end resume. */
function loopInsertions({ outer, body }: Record<"outer" | "body", z.infer<typeof spanSchema>>) {
  const scopes = `${LOOP_SCOPES}${outer.start}`;
  return [
    {
      at: outer.start,
      text: `{const ${scopes}=${AWAIT_HOOKS.PAUSE}();`
    },
    {
      at: body.start,
      text: `{${resume(scopes)}`
    },
    {
      at: body.end,
      text: "}"
    },
    {
      at: outer.end,
      text: `;${resume(scopes)}}`
    }
  ];
}

function insertions(program: unknown) {
  const found: Insertion[] = [];
  const pending: {
    node: unknown;
    outer?: z.infer<typeof spanSchema> | undefined;
  }[] = [{ node: program }];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, outer } = next;
    if (typeof node !== "object" || node === null) {
      continue;
    }

    const span = spanSchema.safeParse(node).data;
    if (span && SUSPENDING.has(span.type)) {
      found.push(
        {
          at: span.start,
          text: `${AWAIT_HOOKS.RESUME}(${AWAIT_HOOKS.PAUSE}(),`
        },
        {
          at: span.end,
          text: ")"
        }
      );
    }

    const loop = loopSchema.safeParse(node);
    if (loop.success && span) {
      found.push(
        ...loopInsertions({
          outer: outer ?? span,
          body: loop.data.body
        })
      );
    }

    const labelled = labelSchema.safeParse(node).success ? (outer ?? span) : undefined;
    pending.push(
      ...Object.values(node).map(child => ({
        node: child,
        outer: labelled
      }))
    );
  }

  // From the end, so earlier positions hold
  return found.sort((one, other) => other.at - one.at);
}

/** `code`, the body of an async function, with each suspension wrapped; no line moves. */
export function keepScopeOverAwaits(code: string) {
  const wrapped = `${WRAP_START}${code}${WRAP_END}`;
  let rewritten = wrapped;
  for (const { at, text } of insertions(parseAst(wrapped))) {
    rewritten = `${rewritten.slice(0, at)}${text}${rewritten.slice(at)}`;
  }

  return rewritten.slice(WRAP_START.length, -WRAP_END.length);
}
