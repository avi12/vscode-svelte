import type { SurroundImport, SurroundInsert } from "#entrypoint/registrations/surround.ts";

// The edit that imports a component into a Svelte file's instance `<script>`, written as text so a test needs no editor
const INSTANCE_SCRIPT = /<script(?![^>]*\b(?:module|context\s*=\s*["']module["']))[^>]*>/u;
const INDENT = "  ";

function statementOf({ name, from, isDefault }: SurroundImport) {
  return isDefault ? `import ${name} from "${from}";` : `import { ${name} } from "${from}";`;
}

/** Whether the scripts already import `name` (default, named or aliased). */
function isImported({ text, name }: { text: string; name: string }) {
  const scripts = Array.from(text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gu), ([, body]) => body ?? "");
  const statement = new RegExp(String.raw`\bimport\b[^;]*?(?:\b${name}\b)[^;]*?\bfrom\b`, "u");
  return scripts.some(body => statement.test(body));
}

/**
 * Where and what to insert to import `spec` into the file: after the opening of the instance `<script>`, or a new
 * `<script>` at the top when there is none. `undefined` when the name is already imported.
 *
 * @example
 * importInsert({ text: "<p/>", spec: { name: "Card", from: "lib" } });
 * // { offset: 0, text: '<script>\n  import { Card } from "lib";\n</script>\n\n' }
 */
export function importInsert({ text, spec, eol = "\n" }: { text: string; spec: SurroundImport; eol?: string }) {
  if (
    isImported({
      text,
      name: spec.name
    })
  ) {
    return undefined;
  }

  const statement = statementOf(spec);
  const match = INSTANCE_SCRIPT.exec(text);
  if (!match) {
    return {
      offset: 0,
      text: `<script>${eol}${INDENT}${statement}${eol}</script>${eol}${eol}`
    } satisfies SurroundInsert;
  }

  return {
    offset: match.index + match[0].length,
    text: `${eol}${INDENT}${statement}`
  } satisfies SurroundInsert;
}
