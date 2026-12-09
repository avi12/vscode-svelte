// @ts-check
// An import's specifier rewritten in the code, by position
"use strict";

/**
 * The edit that points an import at `target`: a literal `import()` spans its quotes, a static one only what is between
 * them.
 * @param {{ start: number, end: number, isDynamic: boolean, target: string }} parts
 * @returns {{ start: number, end: number, text: string }}
 */
function editOf({ start, end, isDynamic, target }) {
  const literal = JSON.stringify(target);
  return {
    start,
    end,
    text: isDynamic ? literal : literal.slice(1, -1)
  };
}

/**
 * @param {{ code: string, edits: readonly ({ start: number, end: number, text: string } | undefined)[] }} parts
 */
function applyEdits({ code, edits }) {
  // From the end, so the positions before an edit hold
  let rewritten = code;
  for (const edit of edits.toReversed()) {
    if (edit) {
      rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end);
    }
  }
  return rewritten;
}

module.exports = {
  applyEdits,
  editOf
};
