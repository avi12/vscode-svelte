// `html.customData` of every element and attribute browsers have that a VS Code this package supports does not know. An
// attribute is written under its element, whose own text is repeated: VS Code lists that element's name a second time
import { attributeText, elementSentence } from "./html-sentences.ts";
import type { AttributeText } from "./html-sentences.ts";
import { htmlNames, isInUse, releaseOf } from "./standards.ts";
import type { HtmlName } from "./standards.ts";
import { isKnownHtml, NEWEST_CHROMIUM, newestTag } from "./vscode-data.ts";

/** VS Code's own mark of an attribute without a value, which it then completes without the quotes. */
const FLAG = "v";

/** Whether browsers have a name that is a standard's, or in the Chromium of the newest VS Code. */
export function isWantedHtml({ compat }: HtmlName) {
  const chrome = releaseOf({
    compat,
    browser: "chrome"
  });
  return isInUse(compat) && (compat.status?.standard_track === true || (chrome ?? Infinity) <= NEWEST_CHROMIUM);
}

function attributeEntry({ tag, attribute = "", reference }: HtmlName) {
  const known = newestTag(tag)?.attributes.find(({ name }) => name === attribute);
  if (known?.description !== undefined) {
    return {
      ...known,
      references: [reference]
    };
  }

  const {
    text,
    values,
    isFlag = false
  }: AttributeText = attributeText({
    tag,
    attribute
  });
  return {
    name: attribute,
    description: text,
    references: [reference],
    ...(isFlag ? { valueSet: FLAG } : {}),
    ...(values ? { values: values.map(name => ({ name })) } : {})
  };
}

/** The elements that are missing or have a missing attribute, and the missing attributes every element takes. */
export function missingHtml() {
  const names = htmlNames().filter(name => isWantedHtml(name) && !isKnownHtml(name));
  const attributes = Map.groupBy(
    names
      .filter(({ attribute }) => attribute !== undefined)
      .toSorted((name, other) => String(name.attribute).localeCompare(String(other.attribute), "en")),
    ({ tag }) => tag
  );
  const elements = new Map(names.filter(({ attribute }) => attribute === undefined).map(name => [name.tag, name]));
  const tags = [...new Set(names.flatMap(({ tag }) => tag ?? []))].toSorted().map(tag => {
    const known = newestTag(tag);
    const element = elements.get(tag);
    return {
      name: tag,
      description: known?.description ?? elementSentence(tag),
      references: known?.references ?? [element?.reference],
      attributes: (attributes.get(tag) ?? []).map(attributeEntry)
    };
  });
  return {
    tags,
    globalAttributes: (attributes.get(undefined) ?? []).map(attributeEntry)
  };
}
