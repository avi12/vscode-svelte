import assert from "node:assert/strict";
import { test } from "node:test";

import { fakeUri } from "#testing/window/fake-uri.ts";

import { policyText } from "./csp.ts";
import { mergedOptions } from "./options.ts";

function root(folder: string) {
  return fakeUri({ filePath: folder });
}

test("the caller's sources follow the shell's own, and a frame source adds its directive", () => {
  assert.equal(
    policyText({
      directives: {
        "default-src": ["'none'"],
        "connect-src": ["self"]
      },
      csp: {
        connect: ["https://api.example.com", "self"],
        frame: ["https://example.com"],
        img: []
      }
    }),
    "default-src 'none'; connect-src self https://api.example.com; frame-src https://example.com"
  );
});

test("a source that would end its directive is refused", () => {
  assert.throws(
    () =>
      policyText({
        directives: {},
        csp: {
          img: ["https:; script-src *"]
        }
      }),
    /csp\.img/
  );
});

test("options merge with what the webview had, and what is no longer passed goes away", () => {
  const pagesRoot = root("/pages");
  const first = mergedOptions({
    current: {
      enableForms: false,
      localResourceRoots: [root("/set-earlier")]
    },
    pagesRoot,
    options: {
      enableCommandUris: true,
      localResourceRoots: [root("/media"), root("/pages")]
    }
  });
  assert.equal(first.enableForms, false);
  assert.equal(first.enableCommandUris, true);
  assert.deepEqual(first.localResourceRoots?.map(String), ["/pages", "/set-earlier", "/media"]);
  const second = mergedOptions({
    current: first,
    pagesRoot
  });
  assert.equal(second.enableCommandUris, undefined);
  assert.deepEqual(second.localResourceRoots?.map(String), ["/pages", "/set-earlier"]);
});
