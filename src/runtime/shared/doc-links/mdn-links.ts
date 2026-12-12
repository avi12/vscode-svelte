const MDN_CSS = "https://developer.mozilla.org/docs/Web/CSS/";

// Verified against the live MDN pages (see `resolveDocLink`): each property page below carries one anchor per keyword, named as the keyword.
// A property absent here (cursor, whose table rows carry no ids, and every other page not fetched) falls back to the
// property page; an anchor is never guessed
const LINE_STYLES = ["none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset"];
const ANCHORED_KEYWORDS: Record<string, readonly string[]> = {
  display: [
    "block",
    "inline",
    "flow",
    "flow-root",
    "table",
    "flex",
    "grid",
    "ruby",
    "list-item",
    "contents",
    "none",
    "table-row-group",
    "table-header-group",
    "table-footer-group",
    "table-row",
    "table-cell",
    "table-column-group",
    "table-column",
    "table-caption",
    "inline-block",
    "inline-table",
    "inline-flex",
    "inline-grid"
  ],
  position: ["static", "relative", "absolute", "fixed", "sticky"],
  overflow: ["visible", "hidden", "clip", "scroll", "auto"],
  "text-align": ["start", "end", "left", "right", "center", "justify", "match-parent"],
  "font-weight": ["normal", "bold", "lighter", "bolder"],
  "transition-timing-function": [
    "ease",
    "linear",
    "ease-in",
    "ease-out",
    "ease-in-out",
    "jump-start",
    "jump-end",
    "jump-none",
    "jump-both",
    "start",
    "end",
    "step-start",
    "step-end"
  ],
  "border-style": LINE_STYLES,
  "list-style-type": [
    "none",
    "disc",
    "circle",
    "square",
    "decimal",
    "cjk-decimal",
    "decimal-leading-zero",
    "lower-roman",
    "upper-roman",
    "lower-greek",
    "lower-alpha",
    "upper-alpha",
    "disclosure-open",
    "disclosure-closed"
  ]
};
const STANDARD_PROPERTY = /^[a-z][a-z-]*$/u;
const KEYWORD = /^[a-z][a-z-]*$/u;

/** The MDN anchor of a value, only when verified above. */
export function mdnAnchoredUrl({ property, value }: { property: string; value: string }) {
  const keyword = value.trim().toLowerCase();
  const isAnchored = KEYWORD.test(keyword) && ANCHORED_KEYWORDS[property]?.includes(keyword) === true;
  return isAnchored ? `${MDN_CSS}${property}#${keyword}` : undefined;
}

/** The MDN page of a standard CSS property, none for a custom, vendor or plugin name. */
export function mdnPropertyUrl(property: string) {
  return STANDARD_PROPERTY.test(property) ? `${MDN_CSS}${property}` : undefined;
}

/**
 * The MDN page of a standard CSS property, at the anchor of a value when MDN has one for it.
 *
 * @example
 * mdnValueUrl({ property: "display", value: "flex" }); // ".../Web/CSS/display#flex"
 */
export function mdnValueUrl({ property, value }: { property: string; value?: string | undefined }) {
  return (
    (value === undefined
      ? undefined
      : mdnAnchoredUrl({
          property,
          value
        })) ?? mdnPropertyUrl(property)
  );
}
