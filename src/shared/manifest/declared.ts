// What entrypoints declare of the manifest, written into `package.json` beside the hand-written contributions. The
// manifest records what was written, so a declaration that is gone takes its contribution with it
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { MANIFEST_FILE } from "./manifest.ts";
import {
  fieldOf,
  idIdentity,
  keybindingIdentity,
  menuIdentity,
  mergedActivationEvents,
  mergedCommands,
  mergedConfiguration,
  mergedKeybindings,
  mergedPlaced,
  placedNames,
  writeNamed
} from "./merge.ts";
import { manifestSchema, RECORD_KEY } from "./model.ts";
import type { Declarations } from "./model.ts";

/** What the manifest records as written of `declared`. */
function recordOf(declared: Declarations) {
  return {
    commands: declared.commands.map(({ command }) => command),
    commandIcons: declared.commands.filter(({ icon }) => icon !== undefined).map(({ command }) => command),
    keybindings: declared.keybindings.map(keybindingIdentity),
    settings: Object.keys(declared.settings),
    views: placedNames({
      lists: declared.views,
      identity: idIdentity
    }),
    viewsContainers: placedNames({
      lists: declared.viewsContainers,
      identity: idIdentity
    }),
    menus: placedNames({
      lists: declared.menus,
      identity: menuIdentity
    }),
    typescriptServerPlugins: (declared.typescriptServerPlugins ?? []).map(({ name }) => name),
    customEditors: (declared.customEditors ?? []).map(({ viewType }) => viewType),
    notebooks: (declared.notebooks ?? []).map(({ type }) => type),
    activationEvents: declared.activationEvents ?? []
  };
}

/** `current` with the declared lists in place of those written before. */
function mergedContributions({
  contributes: current,
  written,
  declared
}: {
  contributes: z.infer<typeof manifestSchema>["contributes"];
  written: z.infer<typeof manifestSchema>[typeof RECORD_KEY];
  declared: Declarations;
}) {
  const contributes: Record<string, unknown> = { ...current };
  const commands = mergedCommands({
    current: current?.commands ?? [],
    written: written.commands,
    writtenIcons: written.commandIcons,
    declared: declared.commands
  });
  const keybindings = mergedKeybindings({
    current: current?.keybindings ?? [],
    written: written.keybindings,
    declared: declared.keybindings
  });
  contributes["commands"] = commands.length > 0 ? commands : undefined;
  contributes["keybindings"] = keybindings.length > 0 ? keybindings : undefined;
  contributes["views"] = mergedPlaced({
    current: current?.views,
    written: written.views,
    declared: declared.views,
    identity: idIdentity
  });
  contributes["viewsContainers"] = mergedPlaced({
    current: current?.viewsContainers,
    written: written.viewsContainers,
    declared: declared.viewsContainers,
    identity: idIdentity
  });
  contributes["menus"] = mergedPlaced({
    current: current?.menus,
    written: written.menus,
    declared: declared.menus,
    identity: menuIdentity
  });

  writeNamed({
    contributes,
    key: "typescriptServerPlugins",
    current: current?.typescriptServerPlugins,
    written: written.typescriptServerPlugins,
    declared: declared.typescriptServerPlugins,
    nameOf: fieldOf("name")
  });
  writeNamed({
    contributes,
    key: "customEditors",
    current: current?.customEditors,
    written: written.customEditors,
    declared: declared.customEditors,
    nameOf: fieldOf("viewType")
  });
  writeNamed({
    contributes,
    key: "notebooks",
    current: current?.notebooks,
    written: written.notebooks,
    declared: declared.notebooks,
    nameOf: fieldOf("type")
  });

  return contributes;
}

/** The manifest with `declared` in place of what was written before; `null` when there is and was nothing. */
export function withDeclarations({ source, declared }: { source: unknown; declared: Declarations }) {
  const manifest = manifestSchema.parse(source);
  const written = manifest[RECORD_KEY];
  const record = recordOf(declared);
  const isUnused = Object.entries(record).every(
    ([key, names]) => names.length === 0 && z.array(z.unknown()).parse(written[key]).length === 0
  );
  if (isUnused) {
    return null;
  }

  const contributes = mergedContributions({
    contributes: manifest.contributes,
    written,
    declared
  });
  // Only a manifest that declares some, or declared some, has the key rewritten
  const isActivationWritten = record.activationEvents.length > 0 || written.activationEvents.length > 0;
  contributes["configuration"] = mergedConfiguration({
    current: manifest.contributes?.configuration,
    title: manifest.displayName ?? manifest.name,
    written: written.settings,
    declared: declared.settings
  });

  return {
    ...Object(source),
    ...(isActivationWritten && {
      activationEvents: mergedActivationEvents({
        current: manifest.activationEvents,
        written: written.activationEvents,
        declared: record.activationEvents
      })
    }),
    contributes,
    [RECORD_KEY]: record
  };
}

/** `manifest` as text, indented and ended as `text` is. */
function asWrittenLike({ manifest, text }: { manifest: unknown; text: string }) {
  const [, indent = "  "] = /\n([ \t]+)"/u.exec(text) ?? [];
  const next = `${JSON.stringify(manifest, null, indent)}\n`;
  return text.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next;
}

/**
 * Writes `declared` into the manifest in `root`, only when that changes it. The file is swapped in whole, and left
 * for the next change when someone else wrote it meanwhile.
 */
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

  const next = asWrittenLike({
    manifest,
    text
  });
  if (next === text) {
    return;
  }

  const partial = `${file}.${process.pid}`;
  writeFileSync(partial, next);

  if (readFileSync(file, "utf8") === text) {
    renameSync(partial, file);
  } else {
    rmSync(partial);
  }
}
