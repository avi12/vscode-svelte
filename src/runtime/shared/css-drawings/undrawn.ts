const XUL = "A XUL layout of old Firefox; it has no look a drawing could stand for";
const MODIFIER = "A modifier written before an alignment, not a value of its own";
const NEEDS_ARGUMENTS = "Written as a function, so there is no keyword picture";

/**
 * The values of a property that are listed on purpose with no drawing, with the reason. A property's keywords are
 * each drawn or named here, so a new keyword in the catalog never goes without a picture unnoticed.
 */
export const UNDRAWN: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map([
  [
    "display",
    new Map([
      ["-moz-deck", XUL],
      ["-moz-grid-group", XUL],
      ["-moz-grid-line", XUL],
      ["-moz-groupbox", XUL],
      ["-moz-inline-stack", XUL],
      ["-moz-marker", XUL],
      ["-moz-popup", XUL],
      ["-moz-stack", XUL]
    ])
  ],
  ["position", new Map([["-ms-page", "Only Internet Explorer's paged media took it; it has no defined look"]])],
  [
    "justify-content",
    new Map([
      ["safe", MODIFIER],
      ["unsafe", MODIFIER]
    ])
  ],
  [
    "align-items",
    new Map([
      ["safe", MODIFIER],
      ["unsafe", MODIFIER]
    ])
  ],
  [
    "align-self",
    new Map([
      ["auto", "Takes the container's align-items, so it has no look of its own"],
      ["safe", MODIFIER],
      ["unsafe", MODIFIER]
    ])
  ],
  ["list-style-type", new Map([["symbols", NEEDS_ARGUMENTS]])],
  ["animation", new Map([["auto", "Belongs to animation-duration and animation-timeline, which have no picture"]])],
  [
    "text-wrap-style",
    new Map([["auto", "Leaves the lines as the browser breaks them, which is what wrapping already shows"]])
  ]
]);
