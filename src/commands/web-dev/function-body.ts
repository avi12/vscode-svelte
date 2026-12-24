// A host module's code as the body of the function that the web runner makes of it
import { moduleRunnerTransform } from "vite";

import { keepAttributes } from "#commands/web-dev/import-attributes.ts";

/** The source map that the server ends a module's code with. */
const INLINE_MAP =
  /\n\/\/# sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,(?<encoded>[\w+/=]+)\s*$/u;
/** The lines that `new Function` puts ahead of a body, as a source map counts them. */
const FUNCTION_HEAD = ";;";

type SourceMap = Parameters<typeof moduleRunnerTransform>[1];

function decoded(encoded: string) {
  const map: SourceMap = JSON.parse(Buffer.from(encoded, "base64").toString());
  return map;
}

/** `code` of the module `id` as the body of a function, whose source map names the lines of the source. */
export async function functionBody({ code, id }: { code: string; id: string }) {
  const written = keepAttributes(code);
  const encoded = INLINE_MAP.exec(written)?.groups?.["encoded"];
  const transformed = await moduleRunnerTransform(
    written.replace(INLINE_MAP, ""),
    encoded === undefined ? null : decoded(encoded),
    id,
    written
  );
  if (!transformed) {
    throw new Error(`${id} could not be transformed`);
  }

  const { map } = transformed;
  if (encoded === undefined || !map?.mappings) {
    return transformed.code;
  }

  const text = JSON.stringify({
    ...map,
    mappings: `${FUNCTION_HEAD}${map.mappings}`
  });
  return `${transformed.code}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(text).toString("base64")}`;
}
