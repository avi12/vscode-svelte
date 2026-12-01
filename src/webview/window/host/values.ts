// How a page's validated values are made fit for VS Code's API

/** An object whose optional properties are absent rather than `undefined`. */
type Defined<Source> = { [Key in keyof Source]: Exclude<Source[Key], undefined> };

function isDefined<Source extends object>(value: object): value is Defined<Source> {
  return Object.values(value).every(property => property !== undefined);
}

/** `source` without its `undefined` properties, which VS Code's option types do not take. */
export function withoutUndefined<Source extends object>(source: Source) {
  const result: object = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined));
  if (!isDefined<Source>(result)) {
    throw new TypeError("A property stayed undefined");
  }

  return result;
}

/**
 * `text` with no Markdown links. VS Code renders them in notifications, `command:` links included, which would let a
 * page offer the user a command it may not run.
 */
export function plainText(text: string) {
  return text.replaceAll("](", "] (");
}
