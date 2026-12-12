// Finds the lines the lab marks: `TODO` notes and `#rrggbb` colours, by offset
const TODO = /\bTODO\b/gu;
const HEX_COLOR = /#[\da-f]{6}\b/giu;

/** The offsets of each `TODO`. */
export function todoOffsets(text: string) {
  return [...text.matchAll(TODO)].map(match => match.index);
}

/** Each `#rrggbb` colour with where it is. */
export function hexColors(text: string) {
  return [...text.matchAll(HEX_COLOR)].map(match => ({
    start: match.index,
    end: match.index + match[0].length,
    color: `#${match[0].slice(1)}` satisfies `#${string}`
  }));
}
