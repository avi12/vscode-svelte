const OPEN = "(";
const CLOSE = ")";
const COMMA = ",";

/** One function call of a declaration value: its lowercase name, its raw arguments and where it sits in the value. */
export interface CssFunction {
  name: string;
  args: string;
  start: number;
  end: number;
}

function depthChange(character: string | undefined) {
  if (character === OPEN) {
    return 1;
  }

  return character === CLOSE ? -1 : 0;
}

/**
 * The text split at the commas that are not inside parentheses, each part trimmed.
 *
 * @example
 * splitTopLevel({ text: "red, rgb(0, 0, 0) 50%" }); // ["red", "rgb(0, 0, 0) 50%"]
 * @param options.text - The arguments of a function.
 * @param options.separator - The character to split at; a comma when left out.
 * @returns The parts in order.
 */
export function splitTopLevel({ text, separator = COMMA }: { text: string; separator?: string }) {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    depth += depthChange(character);

    const isSplit = character === separator && depth === 0;
    if (isSplit) {
      parts.push(text.slice(from, index).trim());
      from = index + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts.filter(part => part !== "");
}

/**
 * Every function call of a value that is not inside another one, with its argument text and range.
 *
 * @example
 * functionsOf("url(a) linear-gradient(red, blue)").map(call => call.name); // ["url", "linear-gradient"]
 * @param value - The text of a declaration value.
 * @returns The calls, outermost only, in order.
 */
export function functionsOf(value: string) {
  const calls: CssFunction[] = [];
  const head = /([a-z-]+)\(/giu;
  let from = 0;
  while (from < value.length) {
    head.lastIndex = from;
    const match = head.exec(value);
    if (match === null) {
      break;
    }

    const open = match.index + match[0].length;
    let depth = 1;
    let cursor = open;
    while (cursor < value.length && depth > 0) {
      depth += depthChange(value[cursor]);
      cursor++;
    }
    const isClosed = depth === 0;
    calls.push({
      name: (match[1] ?? "").toLowerCase(),
      args: value.slice(open, isClosed ? cursor - 1 : cursor),
      start: match.index,
      end: cursor
    });
    from = cursor;
  }
  return calls;
}
