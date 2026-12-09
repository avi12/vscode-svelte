import assert from "node:assert/strict";
import { test } from "node:test";

import { developmentSources } from "#webview/shell/csp.ts";

import { isUndeclared } from "./dev-sources.ts";

const DECLARED = "connect-src https://api.example.com wss://api.example.com:9; img-src https: *.example.org";

function blocked({ url, directive = "connect-src" }: { url: string; directive?: string }) {
  return isUndeclared({
    url: new URL(url),
    directive,
    declared: DECLARED
  });
}

test("the page warns of what the build's policy would block, and of nothing else", () => {
  assert.equal(blocked({ url: "https://api.example.com/a" }), false);
  assert.equal(blocked({ url: "https://other.example.com/a" }), true);
  assert.equal(blocked({ url: "http://api.example.com/a" }), true);
  assert.equal(
    blocked({
      url: "https://anywhere.test/a.png",
      directive: "img-src"
    }),
    false
  );
  assert.equal(
    blocked({
      url: "http://cdn.example.org/a.png",
      directive: "img-src"
    }),
    false
  );
  assert.equal(
    blocked({
      url: "https://example.com/",
      directive: "frame-src"
    }),
    true
  );
});

test("a source the development shell's schemes do not cover stays in its policy", () => {
  const { csp } = developmentSources({
    connect: ["https://api.example.com", "api.example.com:80", "'self'", "my-scheme:"]
  });
  assert.deepEqual(csp.connect, ["'self'", "my-scheme:"]);
});
