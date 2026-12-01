/** A TODO or FIXME and the rest of its line. */
const TODO_PATTERN = /\b(?:TODO|FIXME)\b.*/g;

/** Where a TODO sits in a text, as offsets. */
interface Todo {
  readonly start: number;
  readonly end: number;
}

/** Every TODO in `text`, in order. */
export function findTodos(text: string) {
  return Array.from(
    text.matchAll(TODO_PATTERN),
    match =>
      ({
        start: match.index,
        end: match.index + match[0].length
      }) satisfies Todo
  );
}
