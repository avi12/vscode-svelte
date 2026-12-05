// Takes a snapshot of the `chrome.*` namespaces from an `@types/chrome` that is already on disk. This repository does
// not depend on it, so the snapshot is committed: `node scripts/parity/enumerate/chrome.ts <path to @types/chrome>`
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import typescript from "typescript";
import * as z from "zod";

const SNAPSHOT = new URL("../map/web/chrome-snapshot.json", import.meta.url);
/** Each namespace's members are one space separated string, which keeps a namespace to a line. */
const snapshotSchema = z.object({
  version: z.string(),
  namespaces: z.record(
    z.string(),
    z.string().transform(members => members.split(" ").filter(Boolean))
  )
});

/** The committed snapshot. */
export function chromeSnapshot() {
  return snapshotSchema.parse(JSON.parse(readFileSync(SNAPSHOT, "utf8")));
}

function nameOf(statement: typescript.Statement) {
  if (typescript.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map(({ name }) => name.getText());
  }

  const isMember = typescript.isFunctionDeclaration(statement) || typescript.isEnumDeclaration(statement);
  return isMember && statement.name ? [statement.name.text] : [];
}

function takeSnapshot(folder: string) {
  const file = path.join(folder, "index.d.ts");
  const source = typescript.createSourceFile(file, readFileSync(file, "utf8"), typescript.ScriptTarget.ESNext, true);
  const namespaces: Record<string, Set<string>> = {};

  function walk({ node, trail }: { node: typescript.ModuleDeclaration; trail: string[] }) {
    const { body } = node;
    // `namespace system.cpu` parses as a namespace within a namespace
    if (body && typescript.isModuleDeclaration(body)) {
      walk({
        node: body,
        trail: [...trail, body.name.getText()]
      });
      return;
    }

    if (!body || !typescript.isModuleBlock(body)) {
      return;
    }

    for (const statement of body.statements) {
      if (typescript.isModuleDeclaration(statement)) {
        walk({
          node: statement,
          trail: [...trail, statement.name.getText().replace(/^_/, "")]
        });
      } else if (trail.length > 0) {
        const members = (namespaces[trail.join(".")] ??= new Set());
        for (const name of nameOf(statement)) {
          members.add(name);
        }
      }
    }
  }

  for (const statement of source.statements) {
    if (typescript.isModuleDeclaration(statement) && statement.name.getText() === "chrome") {
      walk({
        node: statement,
        trail: []
      });
    }
  }

  const { version } = z
    .object({ version: z.string() })
    .parse(JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")));
  const lines = Object.keys(namespaces)
    .sort()
    .map(name => `    ${JSON.stringify(name)}: ${JSON.stringify([...(namespaces[name] ?? [])].sort().join(" "))}`);
  writeFileSync(
    fileURLToPath(SNAPSHOT),
    `{\n  "version": ${JSON.stringify(version)},\n  "namespaces": {\n${lines.join(",\n")}\n  }\n}\n`
  );
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2);
  if (folder === undefined) {
    throw new Error("Pass the folder of an @types/chrome");
  }

  takeSnapshot(folder);
}
