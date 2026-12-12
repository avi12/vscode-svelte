import assert from "node:assert/strict";
import { test } from "node:test";

import { fittedHeight, viewportRows } from "./sticky-height.ts";

function span({ first, last }: { first: number; last: number }) {
  return [
    {
      start: {
        line: first
      },
      end: {
        line: last
      }
    }
  ];
}

/** The height of a page that asks for 30 lines, in an editor 40 lines tall. */
function heightFor(codeLines: number) {
  return fittedHeight({
    height: 30,
    codeLines,
    rows: 40
  });
}

test("takes all it asks for when the code leaves the room", () => {
  assert.equal(heightFor(5), 30);
});

test("takes what the code and the margin leave", () => {
  assert.equal(heightFor(20), 18);
});

test("keeps a third of the editor however long the code is", () => {
  assert.equal(heightFor(100), 14);
});

test("never takes more than it asks for, even as its minimum", () => {
  assert.equal(
    fittedHeight({
      height: 6,
      codeLines: 100,
      rows: 40
    }),
    6
  );
});

test("counts the rows the inset covers, so its size does not change the answer", () => {
  for (const height of [10, 20]) {
    const rows = viewportRows({
      visible: span({
        first: 100,
        last: 139 - height
      }),
      lineCount: 1000,
      shown: {
        line: 105,
        height
      }
    });

    assert.equal(rows, 40);
  }
});

test("keeps its count while only a part of the inset shows at an edge", () => {
  const rows = viewportRows({
    visible: span({
      first: 100,
      last: 136
    }),
    lineCount: 1000,
    shown: {
      line: 136,
      height: 18
    },
    previous: 40
  });

  assert.equal(rows, 40);
});

test("keeps its count at the end of the document, where fewer lines show than fit", () => {
  const rows = viewportRows({
    visible: span({
      first: 990,
      last: 999
    }),
    lineCount: 1000,
    previous: 40
  });

  assert.equal(rows, 40);
});
