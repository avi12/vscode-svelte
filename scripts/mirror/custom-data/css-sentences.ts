// One sentence for each CSS name whose text neither VS Code nor a data set has, written from the drafts of css-gaps-1,
// css-borders-4, css-overflow-5, css-text-4, css-grid-3, css-view-transitions-2, css-speech-1 and selectors-5

/** The properties of the lines in gaps come three times: for columns, for rows and for both. */
const GAP_LINES = {
  "column-rule": "the lines between columns",
  "row-rule": "the lines between rows",
  rule: "the lines between columns and between rows"
};
const GAP_SENTENCES = {
  "": "Draws LINES: their width, style and color",
  "-width": "Sets the width of LINES; a list gives each line its own",
  "-style": "Sets the style of LINES, such as solid or dashed; a list gives each line its own",
  "-color": "Sets the color of LINES; a list gives each line its own",
  "-break": "Sets whether LINES run on where gaps cross, or start and end at each crossing",
  "-visibility-items": "Sets whether LINES are drawn beside empty areas: always, or only next to items",
  "-inset": "Shortens LINES at their ends, or lengthens them with a negative value",
  "-inset-start": "Shortens LINES at their start, or lengthens them with a negative value",
  "-inset-end": "Shortens LINES at their end, or lengthens them with a negative value",
  "-inset-cap": "Shortens LINES at the ends that meet no other line, such as the container's edge",
  "-inset-cap-start": "Shortens LINES at a start that meets no other line, such as the container's edge",
  "-inset-cap-end": "Shortens LINES at an end that meets no other line, such as the container's edge",
  "-inset-junction": "Shortens LINES at the ends that meet a crossing line",
  "-inset-junction-start": "Shortens LINES at a start that meets a crossing line",
  "-inset-junction-end": "Shortens LINES at an end that meets a crossing line"
};

/** Where a `corner-*` property works; the logical places follow the writing direction. */
const CORNERS = {
  "": "all four corners",
  "-top": "both top corners",
  "-right": "both right corners",
  "-bottom": "both bottom corners",
  "-left": "both left corners",
  "-top-left": "the top left corner",
  "-top-right": "the top right corner",
  "-bottom-right": "the bottom right corner",
  "-bottom-left": "the bottom left corner",
  "-block-start": "both corners at the start of the block direction",
  "-block-end": "both corners at the end of the block direction",
  "-inline-start": "both corners at the start of the inline direction",
  "-inline-end": "both corners at the end of the inline direction",
  "-start-start": "the corner at the start of the block and of the inline direction",
  "-start-end": "the corner at the start of the block and the end of the inline direction",
  "-end-start": "the corner at the end of the block and the start of the inline direction",
  "-end-end": "the corner at the end of the block and of the inline direction"
};

const SENTENCES: ReadonlyMap<string, string> = new Map([
  ...Object.entries(GAP_LINES).flatMap(([prefix, lines]) =>
    Object.entries(GAP_SENTENCES).map(
      ([suffix, sentence]) => [`${prefix}${suffix}`, `${sentence.replace("LINES", lines)}.`] as const
    )
  ),
  ...Object.entries(CORNERS).map(
    ([suffix, place]) => [`corner${suffix}`, `Sets the shape and the radius of ${place} in one declaration.`] as const
  ),
  ["rule-overlap", "Sets which lines are drawn on top where the lines between rows and columns cross."],
  ["color-interpolation", "Sets the color space SVG gradients, animations and blending mix colors in."],
  ["fit-tolerance", "Sets how close in length two tracks count as equal, so grid lanes fill them in order."],
  ["hyphenate-limit-lines", "Sets how many lines in a row may end in a hyphen."],
  ["page-margin-safety", "Sets whether page margins keep the content inside the area a printer can print."],
  ["scroll-axis-lock", "Sets whether a scroll that starts along one axis stays on it, or moves freely along both."],
  ["window-drag", "Sets whether dragging the element moves the window, as a title bar does."],
  ["speak", "Sets whether speech output reads the text of the element."],
  ["view-transition-group", "Sets which view transition group the element's own group is nested in."],
  ["white-space-trim", "Removes the white space at the start or the end of a box, and just before or after it."],
  ["wrap-inside", "Sets whether lines may break inside an inline box, or only when nothing else fits."],
  ["@function", "Defines a custom CSS function: its parameters, and the result a value that calls it gets."],
  [":heading", "Matches every heading, whatever its level."],
  [":heading()", "Matches the headings of the levels listed."],
  [":interest-source", "Matches an element with interestfor while the user shows interest in it."],
  [":interest-target", "Matches the element that interestfor names while the user shows interest in its source."],
  [":navigation-source", "Matches the link, button or form that started the navigation under way."],
  [":target-after", "Matches the scroll markers after the active one in their group."],
  [":target-before", "Matches the scroll markers before the active one in their group."],
  ["::column", "The box of each column of a multi-column container."],
  ["::field-content", "The part of a text field that holds the text the user edits."],
  ["::interest-button", "The button the browser adds to an interest source, for showing interest by pressing it."],
  ["::scroll-button()", "A button that scrolls its scroll container in the direction given, or * for each one."],
  ["::search-text", "The matches of the browser's find in page."],
  [
    "::view-transition-group-children()",
    "The box that holds the view transition groups nested in the group of the name given."
  ]
]);

/** What `name` does, in a sentence. */
export function cssSentence(name: string) {
  const sentence = SENTENCES.get(name);
  if (sentence === undefined) {
    throw new Error(`Nothing says what ${name} does: add a sentence to scripts/mirror/custom-data/css-sentences.ts`);
  }

  return sentence;
}
