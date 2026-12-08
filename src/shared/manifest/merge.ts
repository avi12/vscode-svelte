// How what the entrypoints declare takes the place of what was written before, beside what is hand-written
import type * as z from "zod";

import type { configurationSchema, Declarations, namedSchema } from "./model.ts";

type Configuration = z.infer<typeof configurationSchema>;

/** One entry under the name of where it goes. */
interface Placed {
  place: string;
  entry: object;
}

/** Tells one entry under a place from another. */
type Identity = (placed: Placed) => string;

/** A view or a view container is its `id`, wherever it goes. */
export function idIdentity({ entry }: Placed) {
  return String(Object(entry).id);
}

/** What tells one menu entry from another, which may be hand-written. */
export function menuIdentity({ place, entry }: Placed) {
  const { command, when, group } = Object(entry);
  return [place, command, when ?? "", group ?? ""].join(" | ");
}

/** What tells one shortcut of a command from another, which may be hand-written. */
export function keybindingIdentity(entry: object) {
  const { command, key, mac, when } = Object(entry);
  return [command, key, mac, when].filter(value => value !== undefined).join(" | ");
}

/**
 * The commands with `declared` in place of what was written before. A command keeps its hand-written fields, such as
 * `icon` and `enablement`; one that is no longer declared leaves.
 */
export function mergedCommands({
  current,
  written,
  writtenIcons,
  declared
}: {
  current: readonly z.infer<typeof namedSchema>[];
  written: readonly string[];
  writtenIcons: readonly string[];
  declared: Declarations["commands"];
}) {
  const entries = declared.map(entry => {
    const previous: Record<string, unknown> = { ...current.find(({ command }) => command === entry.command) };
    if (written.includes(entry.command)) {
      delete previous["title"];
      delete previous["category"];
    }

    if (writtenIcons.includes(entry.command)) {
      delete previous["icon"];
    }

    return {
      ...previous,
      ...entry
    };
  });
  const taken = new Set([...written, ...declared.map(({ command }) => command)]);
  return [...current.filter(({ command }) => !taken.has(command)), ...entries];
}

/** The shortcuts with `declared` in place of what was written before, beside every other hand-written one. */
export function mergedKeybindings({
  current,
  written,
  declared
}: {
  current: readonly object[];
  written: readonly string[];
  declared: Declarations["keybindings"];
}) {
  const taken = new Set([...written, ...declared.map(keybindingIdentity)]);
  return [...current.filter(entry => !taken.has(keybindingIdentity(entry))), ...declared];
}

/** Puts `declared` into the list `key` of `contributes` in place of those written before; without any, it leaves. */
export function writeNamed<Entry extends object>({
  contributes,
  key,
  current = [],
  written,
  declared = [],
  nameOf
}: {
  contributes: Record<string, unknown>;
  key: string;
  current: readonly object[] | undefined;
  written: readonly string[];
  declared: readonly Entry[] | undefined;
  nameOf: (entry: object) => string;
}) {
  const taken = new Set([...written, ...declared.map(nameOf)]);
  const entries = [...current.filter(entry => !taken.has(nameOf(entry))), ...declared];
  if (entries.length > 0) {
    contributes[key] = entries;
    return;
  }

  delete contributes[key];
}

/** What a list's entry is named by, in the field `field`. */
export function fieldOf(field: string) {
  return (entry: object) => String(Object(entry)[field]);
}

/** What was declared of each place, as the record names it. */
export function placedNames({ lists, identity }: { lists: Record<string, readonly object[]>; identity: Identity }) {
  return Object.entries(lists).flatMap(([place, entries]) =>
    entries.map(entry =>
      identity({
        place,
        entry
      })
    )
  );
}

/** Each place's entries with `declared` in place of what was written before; `undefined` when none is left. */
export function mergedPlaced({
  current = {},
  written,
  declared,
  identity
}: {
  current: Record<string, readonly object[]> | undefined;
  written: readonly string[];
  declared: Record<string, readonly object[]>;
  identity: Identity;
}) {
  const taken = new Set([
    ...written,
    ...placedNames({
      lists: declared,
      identity
    })
  ]);
  const places = [...new Set([...Object.keys(current), ...Object.keys(declared)])];
  const merged = places
    .map(place => {
      const kept = (current[place] ?? []).filter(
        entry =>
          !taken.has(
            identity({
              place,
              entry
            })
          )
      );
      return [place, [...kept, ...(declared[place] ?? [])]] as const;
    })
    .filter(([, entries]) => entries.length > 0);
  return merged.length > 0 ? Object.fromEntries(merged) : undefined;
}

/** The activation events with `declared` in place of those written before, after the hand-written ones. */
export function mergedActivationEvents({
  current = [],
  written,
  declared
}: {
  current: readonly string[] | undefined;
  written: readonly string[];
  declared: readonly string[];
}) {
  const own = current.filter(event => !written.includes(event) && !declared.includes(event));
  return [...own, ...declared];
}

/**
 * The configuration with `declared` in its first block in place of what was written before; a block without a setting
 * leaves, and a list stays one.
 */
export function mergedConfiguration({
  current,
  title,
  written,
  declared
}: {
  current: Configuration | Configuration[] | undefined;
  title: string | undefined;
  written: readonly string[];
  declared: Record<string, unknown>;
}) {
  const stale = new Set([...written, ...Object.keys(declared)]);
  const kept = [current ?? []].flat().map(block => ({
    ...block,
    properties: Object.fromEntries(Object.entries(block.properties).filter(([name]) => !stale.has(name)))
  }));
  const [
    first = {
      title,
      properties: {}
    },
    ...others
  ] = kept;
  const all = [
    {
      ...first,
      properties: {
        ...first.properties,
        ...declared
      }
    },
    ...others
  ].filter(({ properties }) => Object.keys(properties).length > 0);
  const [only] = all;
  const isList = all.length > 1 || Array.isArray(current);
  return isList ? all : only;
}
