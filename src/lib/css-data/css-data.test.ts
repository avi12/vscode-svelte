import assert from "node:assert/strict";
import test from "node:test";

import { cssKeywordDocs } from "./css-data.ts";

test("every property has a page and every value a sentence and a link", () => {
  const docs = cssKeywordDocs();
  assert.ok(docs.length > 500);
  for (const doc of docs) {
    assert.match(doc.url ?? "", /^https:\/\/developer\.mozilla\.org\//u, doc.name);
    for (const value of doc.values ?? []) {
      assert.ok((value.description ?? "").length >= 8, `${doc.name}: ${value.name} has no sentence`);
      assert.match(value.url ?? "", /^https:\/\/developer\.mozilla\.org\//u, `${doc.name}: ${value.name}`);
      assert.doesNotMatch(value.description ?? "", /^A (keyword )?value of S+.?$/u, `${doc.name}: ${value.name}`);
    }
  }
});
