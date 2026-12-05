// Every runtime entry point of the `vscode` module, parsed from the installed types. Interfaces and type aliases are
// not rows (they exist only for the compiler), except the objects the editor hands an extension
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import typescript from "typescript";

const MemberKind = {
  FUNCTION: "function",
  VALUE: "value",
  EVENT: "event",
  CLASS: "class",
  ENUM: "enum"
} as const;

type MemberKind = (typeof MemberKind)[keyof typeof MemberKind];

/** Interfaces whose members are entry points: the editor hands an extension these objects. */
const HANDED_INTERFACES = [
  "ExtensionContext",
  "Memento",
  "SecretStorage",
  "Clipboard",
  "FileSystem",
  "Webview"
] as const;

/** The namespace of what `vscode` itself holds. */
const ROOT = "vscode";

interface VsCodeMember {
  id: string;
  namespace: string;
  kind: MemberKind;
}

function isHanded(name: string) {
  return HANDED_INTERFACES.some(handed => handed === name);
}

function kindOfType(type: typescript.TypeNode | undefined) {
  return type?.getText().startsWith("Event<") ? MemberKind.EVENT : MemberKind.VALUE;
}

function entry({ name, kind }: { name: string; kind: MemberKind }) {
  return {
    name,
    kind
  };
}

type Entry = ReturnType<typeof entry>;

function declarationOf(statement: typescript.Statement) {
  if (typescript.isFunctionDeclaration(statement)) {
    return {
      name: statement.name,
      kind: MemberKind.FUNCTION
    };
  }

  if (typescript.isClassDeclaration(statement)) {
    return {
      name: statement.name,
      kind: MemberKind.CLASS
    };
  }

  return typescript.isEnumDeclaration(statement)
    ? {
        name: statement.name,
        kind: MemberKind.ENUM
      }
    : null;
}

function membersOfStatement(statement: typescript.Statement) {
  if (typescript.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map(({ name, type }) =>
      entry({
        name: name.getText(),
        kind: kindOfType(type)
      })
    );
  }

  const declaration = declarationOf(statement);
  const name = declaration?.name?.text;
  return declaration === null || name === undefined
    ? []
    : [
        entry({
          name,
          kind: declaration.kind
        })
      ];
}

function membersOfInterface({ members }: typescript.InterfaceDeclaration) {
  return members.flatMap(member => {
    const name = member.name?.getText();
    if (name === undefined) {
      return [];
    }

    return [
      entry({
        name,
        kind: typescript.isPropertySignature(member) ? kindOfType(member.type) : MemberKind.FUNCTION
      })
    ];
  });
}

/** The members of the installed `@types/vscode`, one per id. */
export function vscodeMembers() {
  const file = fileURLToPath(import.meta.resolve("@types/vscode/package.json")).replace("package.json", "index.d.ts");
  const source = typescript.createSourceFile(file, readFileSync(file, "utf8"), typescript.ScriptTarget.ESNext, true);
  const members = new Map<string, VsCodeMember>();

  function add({ namespace, entries }: { namespace: string; entries: Entry[] }) {
    for (const { name, kind } of entries) {
      const id = namespace === ROOT ? name : `${namespace}.${name}`;
      members.set(id, {
        id,
        namespace,
        kind
      });
    }
  }

  function walk({
    statements,
    namespace
  }: {
    statements: typescript.NodeArray<typescript.Statement>;
    namespace: string;
  }) {
    for (const statement of statements) {
      if (typescript.isModuleDeclaration(statement)) {
        const { body, name } = statement;
        if (body && typescript.isModuleBlock(body)) {
          walk({
            statements: body.statements,
            namespace: name.text === ROOT ? ROOT : name.text
          });
        }
      } else if (typescript.isInterfaceDeclaration(statement) && isHanded(statement.name.text)) {
        add({
          namespace: statement.name.text,
          entries: membersOfInterface(statement)
        });
      } else {
        add({
          namespace,
          entries: membersOfStatement(statement)
        });
      }
    }
  }

  walk({
    statements: source.statements,
    namespace: ROOT
  });
  return [...members.values()];
}
