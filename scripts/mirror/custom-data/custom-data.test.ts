import assert from "node:assert/strict";
import { test } from "node:test";

import * as z from "zod";

import missingCss from "#lib/css-data/missing.generated.json" with { type: "json" };
import missingHtml from "#lib/html-data/missing.generated.json" with { type: "json" };

import { isWantedHtml } from "./html.ts";
import { CssList, cssNames, htmlNames, isInUse, releaseOf } from "./standards.ts";
import { isKnownCss, isKnownHtml, NEWEST_CHROMIUM } from "./vscode-data.ts";

/** Every entry says what the name does, and where to read on. */
const entries = z.array(
  z.object({
    name: z.string(),
    description: z.union([z.string().min(20), z.object({ value: z.string().min(20) })]),
    references: z.array(z.object({ url: z.string().startsWith("https://") })).min(1)
  })
);
const cssData = z.object({
  version: z.literal(1.1),
  properties: entries,
  atDirectives: entries,
  pseudoClasses: entries,
  pseudoElements: entries
});
const htmlData = z.object({
  version: z.literal(1.1),
  tags: z.array(
    z.object({
      ...entries.element.shape,
      attributes: entries
    })
  ),
  globalAttributes: entries
});

/** An element, an attribute of one, or an attribute every element takes, as text. */
function htmlKey({ tag = "*", attribute = "" }: { tag?: string | undefined; attribute?: string | undefined }) {
  return `${tag} ${attribute}`;
}

for (const list of Object.values(CssList)) {
  test(`css.customData lists what VS Code lacks of ${list}, and nothing the standards do not have`, () => {
    const listed = new Set(cssData.parse(missingCss)[list].map(({ name }) => name));
    const names = cssNames(list);
    assert.deepEqual([...listed.difference(new Set(names.map(({ name }) => name)))], []);
    const shipped = names.filter(({ compat }) => {
      const release =
        compat &&
        releaseOf({
          compat,
          browser: "chrome"
        });
      return isInUse(compat) && (release ?? Infinity) <= NEWEST_CHROMIUM;
    });
    assert.ok(shipped.length > 0);
    const unknown = shipped.filter(
      ({ name }) =>
        !listed.has(name) &&
        !isKnownCss({
          list,
          name
        })
    );
    assert.deepEqual(
      unknown.map(({ name }) => name),
      []
    );
  });
}

test("html.customData lists what VS Code lacks of the elements and attributes browsers have, and nothing else", () => {
  const { tags, globalAttributes } = htmlData.parse(missingHtml);
  const listed = new Set([
    ...tags.flatMap(({ name: tag, attributes }) => [
      htmlKey({ tag }),
      ...attributes.map(({ name: attribute }) =>
        htmlKey({
          tag,
          attribute
        })
      )
    ]),
    ...globalAttributes.map(({ name: attribute }) => htmlKey({ attribute }))
  ]);
  const wanted = htmlNames().filter(isWantedHtml);
  assert.deepEqual([...listed.difference(new Set(wanted.map(htmlKey)))], []);
  assert.deepEqual(wanted.filter(name => !listed.has(htmlKey(name)) && !isKnownHtml(name)).map(htmlKey), []);
});

test("the names a user met as unknown are there", () => {
  const css = cssData.parse(missingCss);
  const properties = css.properties.map(({ name }) => name);
  // `rule` is in no VS Code yet, `corner-shape` only in newer ones than the oldest supported
  assert.ok(properties.includes("rule") && properties.includes("corner-shape"));
  assert.ok(css.atDirectives.some(({ name }) => name === "@function"));
  const button = htmlData.parse(missingHtml).tags.find(({ name }) => name === "button");
  assert.ok(button?.attributes.some(({ name }) => name === "commandfor"));
});
