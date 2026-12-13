import assert from "node:assert/strict";
import test from "node:test";

import { htmlAttributeDocs } from "./docs.ts";

test("every attribute has a sentence and a link, and every value one of each", () => {
  const docs = htmlAttributeDocs();
  assert.ok(docs.length >= 400);
  for (const doc of docs) {
    assert.ok(doc.description.length >= 8, doc.name);
    assert.match(doc.url, /^https:\/\//u, doc.name);
    for (const value of doc.values) {
      assert.ok((value.description ?? "").length >= 8, `${doc.name}: ${value.name}`);
      assert.match(value.url, /^https:\/\//u, `${doc.name}: ${value.name}`);
    }
  }
});

test("a global attribute has no tag and a tag's attribute names it", () => {
  const docs = htmlAttributeDocs();
  assert.equal(docs.find(doc => doc.name === "accesskey")?.parent, undefined);
  assert.ok(docs.some(doc => doc.parent === "input"));
});
