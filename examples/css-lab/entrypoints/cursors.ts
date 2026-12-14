import { defineCursors } from "vscode-svelte/entrypoints";

const BRUSH_TIP_X = 2;
const BRUSH_TIP_Y = 14;

// `cursor: brush` previews like a `url()`, with the hotspot marked
export default defineCursors({
  cursors: {
    brush: {
      image: "assets/brush.svg",
      hotspot: {
        x: BRUSH_TIP_X,
        y: BRUSH_TIP_Y
      }
    }
  }
});
