// What a line of the gutter offers: the click and the menu entries of its markers, as one list the hover's links, the
// CodeLens and the line number's menu all read, so each surface runs the same action by its index
import type { GutterClick, LineMarker, LinkTarget } from "#entrypoint/gutter/markers.ts";

/** One thing a line offers to run. */
export interface GutterAction {
  title: string;
  run(click: GutterClick): unknown;
}

/** What the click of a marker does: its code, then its target, opened by `open`. */
function clickOf({ marker, open }: { marker: LineMarker; open: (targets: readonly LinkTarget[]) => unknown }) {
  const { onClick, target, label, tooltip } = marker;
  if (!onClick && target === undefined) {
    return undefined;
  }

  const targets = target === undefined ? [] : [target].flat();
  return {
    title: label ?? tooltip ?? (targets.length > 0 ? "Go to" : "Run"),
    async run(click) {
      await onClick?.(click);

      if (targets.length > 0) {
        await open(targets);
      }
    }
  } satisfies GutterAction;
}

/** The actions of the markers of one line, the clicks first and then the menu entries, in the markers' order. */
export function actionsOf({
  markers,
  open
}: {
  markers: readonly LineMarker[];
  open: (targets: readonly LinkTarget[]) => unknown;
}) {
  const clicks = markers.flatMap(
    marker =>
      clickOf({
        marker,
        open
      }) ?? []
  );
  const entries = markers.flatMap(({ menu = [] }) => menu);
  return [...clicks, ...entries];
}

/** The line a marker stands beside, from its `line` or its `offset`. */
export function lineOfMarker({
  marker,
  lineAt
}: {
  marker: Pick<LineMarker, "line" | "offset">;
  lineAt: (offset: number) => number;
}) {
  if (marker.line !== undefined) {
    return marker.line;
  }

  return lineAt(marker.offset ?? 0);
}

/** Groups values by a key, keeping their order: the markers by line, the lines by icon. */
export function groupBy<Value, Key>({ values, keyOf }: { values: readonly Value[]; keyOf: (value: Value) => Key }) {
  const groups = new Map<Key, Value[]>();
  for (const value of values) {
    const key = keyOf(value);
    const group = groups.get(key);
    if (group) {
      group.push(value);
    } else {
      groups.set(key, [value]);
    }
  }

  return groups;
}

/** A `command:` link that runs one action of one line: the arguments are the document, the line and the index. */
export function commandLink({
  command,
  uri,
  line,
  index
}: {
  command: string;
  uri: string;
  line: number;
  index: number;
}) {
  return `command:${command}?${encodeURIComponent(JSON.stringify([uri, line, index]))}`;
}

/** Escapes text for Markdown, so a tooltip is shown as written. */
export function escapeMarkdown(text: string) {
  return text.replaceAll(/[\\`*_{}[\]()#+\-.!|<>]/gu, character => `\\${character}`);
}

/** The Markdown of a line's popup: the tooltips, the popups, then a link per action. */
export function popupMarkdown({
  markers,
  actions,
  linkOf
}: {
  markers: readonly Pick<LineMarker, "tooltip" | "popup">[];
  actions: readonly Pick<GutterAction, "title">[];
  linkOf: (index: number) => string;
}) {
  const texts = markers.flatMap(({ tooltip, popup }) => [
    ...(tooltip === undefined ? [] : [escapeMarkdown(tooltip)]),
    ...(popup === undefined ? [] : [popup])
  ]);
  const links = actions.map(({ title }, index) => `[${escapeMarkdown(title)}](${linkOf(index)})`).join(" · ");
  return [...texts, ...(links ? [links] : [])].join("\n\n");
}
