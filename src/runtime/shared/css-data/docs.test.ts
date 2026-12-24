import assert from "node:assert/strict";
import test from "node:test";

import { cssKeywordDocs } from "./docs.ts";

const PAGE =
  /^https:\/\/(?:developer\.mozilla\.org|drafts\.csswg\.org|drafts\.fxtf\.org|compat\.spec\.whatwg\.org|www\.w3\.org|[a-z]+\.github\.io)\//u;

test("every property has a page and every value a sentence and a link", () => {
  const docs = cssKeywordDocs().filter(doc => doc.kind === "css-property");
  assert.ok(docs.length > 500);
  for (const doc of docs) {
    assert.match(doc.url ?? "", PAGE, doc.name);
    assert.equal(doc.label === "MDN Reference", doc.url?.startsWith("https://developer.mozilla.org/"), doc.name);
    for (const value of doc.values ?? []) {
      assert.ok((value.description ?? "").length >= 8, `${doc.name}: ${value.name} has no sentence`);
      assert.match(value.url ?? "", PAGE, `${doc.name}: ${value.name}`);
      assert.doesNotMatch(value.description ?? "", /^A (keyword )?value of S+.?$/u, `${doc.name}: ${value.name}`);
    }
  }
});

test("the global words, system colours and named colours are documented, a colour with its swatch", () => {
  const values = new Map(
    cssKeywordDocs()
      .filter(doc => doc.kind === "css-value")
      .map(doc => [doc.name, doc])
  );
  for (const name of [
    "inherit",
    "initial",
    "unset",
    "revert",
    "revert-layer",
    "transparent",
    "currentColor",
    "Canvas"
  ]) {
    assert.ok((values.get(name)?.description ?? "").length >= 8, name);
    assert.match(values.get(name)?.url ?? "", /^https:\/\/developer\.mozilla\.org\//u, name);
  }
  assert.match(
    values.get("rebeccapurple")?.description ?? "",
    /^!\[rebeccapurple\]\(data:image\/svg\+xml;base64,.+\) `#663399`$/u
  );
  assert.ok([...values.keys()].filter(name => /^[a-z]+$/u.test(name)).length >= 148);
});

test("every function, at-rule, pseudo and unit has a sentence and a page", () => {
  const docs = new Map(cssKeywordDocs().map(doc => [`${doc.kind} ${doc.name}`, doc]));
  for (const key of [
    "css-function oklch()",
    "css-at-rule @media",
    "css-pseudo :nth-child()",
    "css-pseudo ::before",
    "css-unit cqi"
  ]) {
    const doc = docs.get(key);
    assert.ok((doc?.description ?? "").length >= 8, key);
    assert.match(doc?.url ?? "", PAGE, key);
  }
});
