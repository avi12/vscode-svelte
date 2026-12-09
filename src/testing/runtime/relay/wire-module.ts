// Writes `src/runtime/relay/wire.generated.cjs` from the schema `vscode-relay` derives from its types
import * as z from "zod/mini";

/** What the schema holds of a tagged enum: each variant is a string or an object of one key. */
const variantSchema = z.object({
  const: z.optional(z.string()),
  properties: z.optional(z.record(z.string(), z.unknown()))
});
const variantsSchema = z.object({ oneOf: z.array(variantSchema) });
const wireSchema = z.object({
  command: z.extend(variantsSchema, {
    ["$defs"]: z.object({
      OnAbort: variantsSchema,
      Route: variantsSchema
    })
  }),
  event: z.extend(variantsSchema, {
    ["$defs"]: z.object({ Reason: variantsSchema })
  })
});

/** The tag of a variant, which is its value or its only key. */
function tagOf(variant: z.infer<typeof variantSchema>) {
  return variant.const ?? Object.keys(variant.properties ?? {})[0] ?? "";
}

/** `through` to `THROUGH`, `taken-over` to `TAKEN_OVER`. */
function constantName(tag: string) {
  return tag
    .replaceAll(/[A-Z]/gu, letter => `_${letter}`)
    .replaceAll("-", "_")
    .toUpperCase();
}

function frozen({
  name,
  description,
  variants
}: {
  name: string;
  description: string;
  variants: z.infer<typeof variantSchema>[];
}) {
  const members = variants.map(variant => `    ${constantName(tagOf(variant))}: "${tagOf(variant)}"`);
  return `/** ${description} */\nconst ${name} = Object.freeze(\n  /** @type {const} */ ({\n${members.join(",\n")}\n  })\n);\n`;
}

/** The module's text. */
export function generateWireModule(schema: unknown) {
  const { command, event } = wireSchema.parse(schema);
  return [
    "// @ts-check",
    "// Generated from `tooling/contract/relay/relay.schema.json` by the relay contract test: do not edit. Run the tests",
    "// with UPDATE_CONTRACT=1 after `cargo test -p vscode-relay` rewrote the schema",
    '"use strict";\n',
    frozen({
      name: "RelayCommand",
      description: "What the loader asks.",
      variants: command.oneOf
    }),
    frozen({
      name: "RelayEvent",
      description: "What the relay answers.",
      variants: event.oneOf
    }),
    frozen({
      name: "OnAbort",
      description: "What becomes of the request an abort stops reading.",
      variants: command.$defs.OnAbort.oneOf
    }),
    frozen({
      name: "ProxyRoute",
      description: "How the relay sends a request.",
      variants: command.$defs.Route.oneOf
    }),
    frozen({
      name: "FailureReason",
      description: "Why a request got no whole response: the `reason` of an error event.",
      variants: event.$defs.Reason.oneOf
    }),
    "module.exports = {\n  RelayCommand,\n  RelayEvent,\n  OnAbort,\n  ProxyRoute,\n  FailureReason\n};\n"
  ].join("\n");
}
