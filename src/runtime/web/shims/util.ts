// What the runtime asks of `util` in a web worker

/**
 * Whether two values of plain data, such as an item's properties, hold the same.
 * @param pair - The two
 */
export function isDeepStrictEqual(...[first, second]: [first: unknown, second: unknown]) {
  if (Object.is(first, second)) {
    return true;
  }

  const isComparable = typeof first === "object" && typeof second === "object" && first !== null && second !== null;
  const isOfOneKind = isComparable && Object.getPrototypeOf(first) === Object.getPrototypeOf(second);
  if (!isOfOneKind) {
    return false;
  }

  const entries = Object.entries(first);
  const others = new Map(Object.entries(second));
  if (entries.length !== others.size) {
    return false;
  }

  for (const [key, value] of entries) {
    const isSame: boolean = others.has(key) && Boolean(isDeepStrictEqual(value, others.get(key)));
    if (!isSame) {
      return false;
    }
  }
  return true;
}
