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

  const keys = Object.keys(first);
  if (keys.length !== Object.keys(second).length) {
    return false;
  }

  for (const key of keys) {
    const isSame: boolean = key in second && Boolean(isDeepStrictEqual(Object(first)[key], Object(second)[key]));
    if (!isSame) {
      return false;
    }
  }
  return true;
}
