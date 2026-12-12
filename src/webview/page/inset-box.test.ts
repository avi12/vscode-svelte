import assert from "node:assert/strict";
import { test } from "node:test";

import { insetMeta, readInsetContent } from "#webview/shell/inset-shell.ts";

import { visibleBox } from "./inset-box.ts";

const shell = {
  characterWidth: 7,
  minimap: {
    maxColumn: 120,
    scale: 1
  }
};

test("a page that ends on screen is used from where it comes into view", () => {
  const box = visibleBox({
    spans: [
      {
        left: 200,
        right: 232
      },
      {
        left: 232,
        right: 900
      }
    ],
    pageWidth: 900,
    shell
  });
  assert.deepEqual(box, {
    left: 200,
    width: 700
  });
});

test("a page that runs on past the editor stops short of the minimap and the scroll bar", () => {
  const box = visibleBox({
    spans: [
      {
        left: 50,
        right: 1064
      }
    ],
    pageWidth: 3000,
    shell
  });
  // 14 of scroll bar, 8 of gap, and the minimap's 120 columns at most
  assert.deepEqual(box, {
    left: 50,
    width: 872
  });
});

test("nothing on screen gives no box", () => {
  assert.equal(
    visibleBox({
      spans: [],
      pageWidth: 900,
      shell
    }),
    undefined
  );
});

test("what the shell is told survives its attribute", () => {
  const told = {
    ...shell,
    state: {
      draft: '"><script>'
    }
  };
  const content = /content="([^"]*)"/u.exec(insetMeta(told))?.[1];
  assert.deepEqual(readInsetContent(content ?? ""), told);
});
