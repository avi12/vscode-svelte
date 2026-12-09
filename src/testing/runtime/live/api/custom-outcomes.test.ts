// Looking up a custom document or its editor answers with a typed result; only the provider VS Code calls throws
import assert from "node:assert/strict";
import { test } from "node:test";

import { createCustomDocuments } from "#runtime/live/custom/custom-documents.cjs";
import { describe, found, Missing, missing, orThrow } from "#runtime/live/custom/outcome.cjs";
import { fakeUri } from "#testing/window/fake-uri.ts";

const uri = fakeUri({ filePath: "/a.txt" });

test("a handle nobody opened is Missing, not thrown", () => {
  const documents = createCustomDocuments({
    owners: {
      keep: ({ task }) => task(),
      endOwner: () => undefined
    },
    onError: () => undefined
  });
  const outcome = documents.recordOf({
    uri,
    dispose: () => undefined
  });
  assert.deepEqual(outcome, {
    ok: false,
    error: {
      reason: Missing.DOCUMENT,
      uri
    }
  });
});

test("only the adapter edge throws, with the reason's message", () => {
  assert.equal(orThrow(found(3)), 3);
  assert.throws(
    () =>
      orThrow(
        missing({
          reason: Missing.EDITOR,
          uri
        })
      ),
    /has no editor for/
  );
  assert.match(
    describe({
      reason: Missing.DOCUMENT,
      uri
    }),
    /No custom document is open/
  );
});
