// What entrypoints declare of the manifest, written into `package.json` beside the hand-written contributions. The
// manifest records what was written, so a declaration that is gone takes its contribution with it
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import type { Keybinding } from "#entrypoint/define.ts";

import { MANIFEST_FILE } from "./manifest.ts";

/** The manifest's key for what was written from the entrypoints. */
const RECORD_KEY = "vscodeSvelte";

const namedSchema = z.looseObject({ command: z.string() });
const configurationSchema = z.looseObject({ properties: z.record(z.string(), z.unknown()).default({}) });
const recordSchema = z
  .looseObject({
    commands: z.array(z.string()).default([]),
    keybindings: z.array(z.string()).default([]),
    settings: z.array(z.string()).default([])
  })
  .prefault({});
const manifestSchema = z.looseObject({
  displayName: z.string().optional(),
  name: z.string().optional(),
  contributes: z
    .looseObject({
      commands: z.array(namedSchema).optional(),
      keybindings: z.array(namedSchema).optional(),
      configuration: z.union([configurationSchema, z.array(configurationSchema)]).optional()
    })
    .optional(),
  [RECORD_KEY]: recordSchema
});

/** What the entrypoints declare. */
export interface Declarations {
  commands: {
    command: string;
    title: string;
    category?: string;
  }[];
  keybindings: ({ command: string } & Keybinding)[];
  /** By the setting's full name, its JSON schema. */
  settings: Record<string, unknown>;
}

/** Replaces what was written before with `declared`, after what is hand-written. */
function merged<Entry extends { command: string }>({
  current,
  written,
  declared
}: {
  current: readonly Entry[];
  written: readonly string[];
  declared: readonly Entry[];
}) {
  const taken = new Set([...written, ...declared.map(({ command }) => command)]);
  return [...current.filter(({ command }) => !taken.has(command)), ...declared];
}

/** The manifest with `declared` in place of what was written before; `null` when there is and was nothing. */
export function withDeclarations({ source, declared }: { source: unknown; declared: Declarations }) {
  const manifest = manifestSchema.parse(source);
  const written = manifest[RECORD_KEY];
  const record = {
    commands: declared.commands.map(({ command }) => command),
    keybindings: declared.keybindings.map(({ command }) => command),
    settings: Object.keys(declared.settings)
  };
  const isUnused = [...Object.values(record), written.commands, written.keybindings, written.settings].every(
    names => names.length === 0
  );
  if (isUnused) {
    return null;
  }

  const contributes: Record<string, unknown> = { ...manifest.contributes };
  for (const key of ["commands", "keybindings"] as const) {
    const entries = merged<{ command: string }>({
      current: manifest.contributes?.[key] ?? [],
      written: written[key],
      declared: declared[key]
    });
    contributes[key] = entries.length > 0 ? entries : undefined;
  }

  const current = manifest.contributes?.configuration;
  const blocks = [current ?? []].flat();
  const stale = new Set([...written.settings, ...record.settings]);
  const kept = blocks.map(block => ({
    ...block,
    properties: Object.fromEntries(Object.entries(block.properties).filter(([name]) => !stale.has(name)))
  }));
  const [
    first = {
      title: manifest.displayName ?? manifest.name,
      properties: {}
    },
    ...others
  ] = kept;
  const all = [
    {
      ...first,
      properties: {
        ...first.properties,
        ...declared.settings
      }
    },
    ...others
  ].filter(({ properties }) => Object.keys(properties).length > 0);
  const [only] = all;
  const isList = all.length > 1 || Array.isArray(current);
  contributes["configuration"] = isList ? all : only;

  return {
    ...Object(source),
    contributes,
    [RECORD_KEY]: record
  };
}

/** Writes `declared` into the manifest in `root`, only when that changes it. */
export function writeDeclarations({ root, declared }: { root: string; declared: Declarations }) {
  const file = path.join(root, MANIFEST_FILE);
  const text = readFileSync(file, "utf8");
  const manifest = withDeclarations({
    source: JSON.parse(text),
    declared
  });
  if (manifest === null) {
    return;
  }

  const next = `${JSON.stringify(manifest, null, 2)}\n`;
  if (next !== text.replaceAll("\r\n", "\n")) {
    writeFileSync(file, next);
  }
}
