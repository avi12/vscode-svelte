// What a bundler makes of an import with attributes differs from what the engine does in two ways that it says nothing
// useful of: it reads only attributes that are written in the import, and it names the module that it made of the file
import type { ESTree } from "vite";

import { BLOCK_COMMENT } from "./comments.ts";
import type { Vite } from "./own-vite.ts";

const STRING = String.raw`"[^"\n]*"|'[^'\n]*'|\x60[^\x60$\n]*\x60`;
/** An import of a name with attributes, or an `import()` of a file with a second argument. */
export const WITH_ATTRIBUTES = new RegExp(
  String.raw`\bfrom\s*(?:${STRING})\s*with\s*\{|\bimport\s*\((?:\s|${BLOCK_COMMENT})*(?:${STRING})\s*,`,
  "u"
);
const DEFAULT = "default";

/** The text of a name or a string literal. */
function textOf(node: ESTree.Node) {
  switch (node.type) {
    case "Identifier":
      return node.name;
    case "Literal":
      return String(node.value);
    default:
      return undefined;
  }
}

/** The properties of an object that is written out, with `undefined` for whatever only its evaluation would tell. */
function partsOf(node: ESTree.Node) {
  return node.type === "ObjectExpression"
    ? node.properties.map(part =>
        part.type === "Property" && !part.computed
          ? {
              key: textOf(part.key),
              value: part.value
            }
          : undefined
      )
    : [undefined];
}

/** Whether the options of an `import()` say by themselves which attributes it has. */
function isWritten(options: ESTree.Node) {
  return partsOf(options).every(part => {
    const isAttributes = part?.key === "with";
    return isAttributes ? partsOf(part.value).every(inner => inner?.value.type === "Literal") : part !== undefined;
  });
}

/** The names besides the default one that a statement takes from a module it imports with attributes, and which. */
function namedIn(statement: ESTree.Node) {
  const isFrom = statement.type === "ImportDeclaration" || statement.type === "ExportNamedDeclaration";
  if (!isFrom || !statement.source || statement.attributes.length === 0) {
    return undefined;
  }

  const [type] = statement.attributes.filter(({ key }) => textOf(key) === "type").map(({ value }) => value.value);
  const names = statement.specifiers.flatMap(specifier => {
    switch (specifier.type) {
      case "ImportSpecifier":
        return textOf(specifier.imported) ?? [];
      case "ExportSpecifier":
        return textOf(specifier.local) ?? [];
      default:
        return [];
    }
  });
  return {
    type,
    source: statement.source.value,
    names: names.filter(name => name !== DEFAULT)
  };
}

/** The address of an `import()`, when it is written out. */
function addressIn(source: ESTree.Node) {
  if (source.type === "TemplateLiteral") {
    return source.quasis.length === 1 ? source.quasis[0]?.value.raw : undefined;
  }

  return source.type === "Literal" ? textOf(source) : undefined;
}

/** What is wrong with the attributes of a module's imports, for the message of an error, or `undefined`. */
export function wrongAttributesIn({ vite, program }: { vite: Vite; program: ESTree.Program }) {
  for (const statement of program.body) {
    const { type, source, names: [name] = [] } = namedIn(statement) ?? {};
    if (name !== undefined) {
      const attributes = `"${source}" with { type: "${type}" }`;
      return (
        `imports { ${name} } from ${attributes}, which exports its value as the default alone: write ` +
        `\`import value from ${attributes}\` and take \`${name}\` from \`value\``
      );
    }
  }

  let problem: string | undefined;
  function visitImport({ source, options }: ESTree.ImportExpression) {
    const file = addressIn(source);
    // The engine reads the attributes of an address that is known at run time alone
    const isWrong = file !== undefined && options && !isWritten(options);
    if (isWrong) {
      problem ??=
        `imports "${file}" with attributes that are not written in the \`import()\`, where alone a build can read ` +
        `them: write \`import("${file}", { with: { type: "text" } })\``;
    }
  }

  new vite.Visitor({ ImportExpression: visitImport }).visit(program);
  return problem;
}
