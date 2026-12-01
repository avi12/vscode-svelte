// The language itself, with no VS Code API: the known flags, their values and how a line reads

/** Every flag the application knows, with what it does. */
export const KNOWN_FLAGS: ReadonlyMap<string, string> = new Map([
  ["darkMode", "Draws the application with its dark palette."],
  ["betaSearch", "Replaces search with the new ranking."],
  ["telemetry", "Reports anonymous usage counts."],
  ["offlineSync", "Queues changes while offline and sends them later."]
]);

export const FLAG_VALUE = {
  ON: "on",
  OFF: "off"
} as const;

/** `name = value`; the `d` flag reports where each group sits. */
const FLAG_LINE = /^\s*([a-z]\w*)\s*=[ \t]*([^\s#]*)/di;

export function parseFlag(line: string) {
  const match = FLAG_LINE.exec(line);
  const [, name, value] = match ?? [];
  const [, nameSpan, valueSpan] = match?.indices ?? [];
  const isFlag = name !== undefined && value !== undefined;
  if (!isFlag || nameSpan === undefined || valueSpan === undefined) {
    return undefined;
  }

  return {
    name,
    nameSpan,
    value,
    valueSpan
  };
}

export function isFlagValue(value: string) {
  return Object.values<string>(FLAG_VALUE).includes(value);
}

export function oppositeOf(value: string) {
  return value === FLAG_VALUE.ON ? FLAG_VALUE.OFF : FLAG_VALUE.ON;
}

/** The edits (insert, delete, replace) that turn `from` into `to`. */
function editDistance({ from, to }: { from: string; to: string }) {
  let row = Array.from({ length: to.length + 1 }, (_, column) => column);
  for (const [index, character] of Array.from(from).entries()) {
    const next = [index + 1];
    for (const [column, other] of Array.from(to).entries()) {
      const replaced = (row[column] ?? 0) + (character === other ? 0 : 1);
      next.push(Math.min(replaced, (row[column + 1] ?? 0) + 1, (next[column] ?? 0) + 1));
    }
    row = next;
  }
  return row[to.length] ?? 0;
}

/** The known flag spelled most like `name`. */
export function closestFlag(name: string) {
  const ranked = Array.from(KNOWN_FLAGS.keys(), known => ({
    known,
    distance: editDistance({
      from: name,
      to: known
    })
  })).toSorted((first, second) => first.distance - second.distance);
  return ranked[0]?.known;
}
