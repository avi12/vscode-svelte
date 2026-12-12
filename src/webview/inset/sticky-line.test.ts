import assert from "node:assert/strict";
import { test } from "node:test";

import { stickyLine } from "./sticky-line.ts";
import type { StickyView } from "./sticky-line.ts";

/** An inset 10 lines tall, naturally below line 100, in an editor that shows the lines `first` to `last`. */
function place({ first, last, current }: { first: number; last: number; current?: number }) {
  const view: StickyView = {
    natural: 100,
    height: 10,
    lineCount: 1000,
    visible: [
      {
        start: {
          line: first
        },
        end: {
          line: last
        }
      }
    ],
    ...(current !== undefined && {
      current
    })
  };
  return stickyLine(view);
}

test("stays in its natural place while that is on screen", () => {
  assert.equal(
    place({
      first: 80,
      last: 109,
      current: 100
    }),
    100
  );
});

test("is held at the bottom, leaving room for itself, while its place is further down", () => {
  // 40 lines fit; the inset takes 10 and 2 stay free under it, so it goes below the 28th
  assert.equal(
    place({
      first: 0,
      last: 39,
      current: 100
    }),
    27
  );
  // Shown there, the editor reports the 30 lines of text alone
  assert.equal(
    place({
      first: 0,
      last: 29,
      current: 27
    }),
    27
  );
});

test("is held at the top while its place is further up", () => {
  assert.equal(
    place({
      first: 300,
      last: 339,
      current: 100
    }),
    300
  );
});

test("a line or two of scrolling does not move a held inset that is still on screen", () => {
  assert.equal(
    place({
      first: 298,
      last: 327,
      current: 300
    }),
    300
  );
  assert.equal(
    place({
      first: 301,
      last: 340,
      current: 300
    }),
    301
  );
});

test("goes back once its place is on screen again", () => {
  assert.equal(
    place({
      first: 80,
      last: 119,
      current: 300
    }),
    100
  );
});

test("counts the lines shown, not the ones folded away", () => {
  const line = stickyLine({
    natural: 500,
    height: 2,
    lineCount: 1000,
    visible: [
      {
        start: {
          line: 0
        },
        end: {
          line: 4
        }
      },
      {
        start: {
          line: 50
        },
        end: {
          line: 54
        }
      }
    ]
  });

  assert.equal(line, 50);
});
