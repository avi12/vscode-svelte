import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import { fakeUri } from "#testing/window/fake-uri.ts";

import { CARRY_SCRIPT, CARRY_SCRIPT_SOURCE } from "./carry.ts";
import { policyText } from "./csp.ts";
import { mergedOptions, optionsStamp } from "./options.ts";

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

test("only options beyond a page's own are named in the shell", () => {
  const pagesRoot = root("/pages");
  assert.equal(
    optionsStamp(
      mergedOptions({
        current: {},
        pagesRoot
      })
    ),
    undefined
  );
  assert.match(
    optionsStamp(
      mergedOptions({
        current: {},
        pagesRoot,
        options: {
          localResourceRoots: [root("/media")]
        }
      })
    ) ?? "",
    /media/
  );
});

/** A text field as far as the carry script reads one. */
class Field extends EventTarget {
  readonly tagName = "INPUT";
  readonly type = "text";
  value = "";

  getAttribute() {
    return null;
  }
}

/** One document of a webview whose policy is `policy`, sharing the webview's session storage. */
function load({ policy, storage }: { policy: string; storage: Map<string, string> }) {
  const field = new Field();
  const page = new EventTarget();
  const observed: (() => void)[] = [];
  runInContext(
    CARRY_SCRIPT,
    createContext({
      location: {
        search: "?id=one"
      },
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value)
      },
      document: {
        documentElement: {},
        querySelectorAll: (selector: string) => (selector.startsWith("meta") ? [{ content: policy }] : [field])
      },
      addEventListener: page.addEventListener.bind(page),
      MutationObserver: class {
        constructor(callback: () => void) {
          observed.push(callback);
        }

        observe() {}
        disconnect() {}
      },
      setTimeout: (callback: () => void) => callback(),
      Event
    })
  );
  for (const mutate of observed) {
    mutate();
  }
  return field;
}

test("typed text is put back into a document whose rules changed, and into no other", () => {
  const typed = JSON.stringify({
    stamp: "old",
    values: {
      "INPUT|text|0": "draft"
    }
  });
  const storage = new Map([["vscode-svelte.typed?id=one", typed]]);
  assert.equal(
    load({
      policy: "old",
      storage
    }).value,
    ""
  );
  assert.equal(
    load({
      policy: "new",
      storage
    }).value,
    "draft"
  );
  assert.equal(
    load({
      policy: "new",
      storage
    }).value,
    ""
  );
});

test("the policy's hash is the carry script's", () => {
  const hash = createHash("sha256").update(CARRY_SCRIPT).digest("base64");
  assert.equal(CARRY_SCRIPT_SOURCE, `'sha256-${hash}'`);
});
