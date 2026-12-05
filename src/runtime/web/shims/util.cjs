// @ts-check
// What the runtime asks of `util` in a web worker
"use strict";

/**
 * Whether two values of plain data, such as an item's properties, hold the same.
 * @param {...any} given The two
 * @returns {boolean}
 */
function isDeepStrictEqual(...given) {
  const [first, second] = given;
  if (Object.is(first, second)) {
    return true;
  }

  const isComparable = typeof first === "object" && typeof second === "object" && first !== null && second !== null;
  const isOfOneKind = isComparable && Object.getPrototypeOf(first) === Object.getPrototypeOf(second);
  if (!isOfOneKind) {
    return false;
  }

  const keys = Object.keys(first);
  return (
    keys.length === Object.keys(second).length &&
    keys.every(key => key in second && isDeepStrictEqual(Object(first)[key], Object(second)[key]))
  );
}

module.exports = { isDeepStrictEqual };
