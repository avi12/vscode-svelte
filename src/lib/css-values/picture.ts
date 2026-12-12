import { functionsOf } from "./args.ts";
import type { CssFunction } from "./args.ts";
import { svgOf } from "./canvas.ts";
import { easingPicture } from "./easing.ts";
import { clipPathPicture, filterPicture, shadowPicture, transformPicture } from "./effects.ts";
import { fontPicture } from "./font.ts";
import { gradientPicture } from "./gradient.ts";

const GRADIENT_PROPERTIES = new Set([
  "background",
  "background-image",
  "border-image",
  "border-image-source",
  "mask",
  "mask-image",
  "list-style-image"
]);
const SHADOW_PROPERTIES = new Set(["box-shadow", "text-shadow"]);
const FILTER_PROPERTIES = new Set(["filter", "backdrop-filter"]);
const EASING_PROPERTIES = new Set([
  "transition",
  "transition-timing-function",
  "animation",
  "animation-timing-function"
]);
const GRADIENT_NAME = /^(?:repeating-)?(?:linear|radial|conic)-gradient$/u;
const SHAPES = new Set(["circle", "ellipse", "inset", "polygon"]);

function pictureOf({ property, value, calls }: { property: string; value: string; calls: readonly CssFunction[] }) {
  if (property === "font" || property === "font-family") {
    return fontPicture({
      property,
      value
    });
  }

  if (SHADOW_PROPERTIES.has(property)) {
    return shadowPicture(value);
  }

  if (property === "transform") {
    return calls.length === 0 ? undefined : transformPicture(calls);
  }

  if (FILTER_PROPERTIES.has(property)) {
    return calls.length === 0 ? undefined : filterPicture(calls);
  }

  if (property === "clip-path" || property === "shape-outside") {
    const shape = calls.find(call => SHAPES.has(call.name));
    return shape === undefined ? undefined : clipPathPicture(shape);
  }

  if (EASING_PROPERTIES.has(property)) {
    return calls.map(easingPicture).find(picture => picture !== undefined);
  }

  if (GRADIENT_PROPERTIES.has(property)) {
    const gradient = calls.find(call => GRADIENT_NAME.test(call.name));
    return gradient === undefined ? undefined : gradientPicture(gradient);
  }

  return undefined;
}

/**
 * The picture of a declaration's value, as an SVG document: gradients (`background`, `background-image`, `mask-image`
 * ...), `box-shadow` and `text-shadow`, `transform`, `filter` and `backdrop-filter`, `clip-path`, the `cubic-bezier()`
 * and `steps()` of `transition` and `animation`, and the `font` shorthand and `font-family` list set in their font.
 *
 * @example
 * valuePicture({ property: "background", value: "linear-gradient(90deg, red, blue)" }); // "<svg ...>"
 * @param options - The `property` name, the `value` text as written and the optional `scale` of the drawing (1 is 64 by 40).
 * @returns The SVG text, or undefined when the value has nothing to draw.
 */
export function valuePicture({
  property,
  value,
  scale
}: {
  property: string;
  value: string;
  scale?: number | undefined;
}) {
  const picture = pictureOf({
    property: property.toLowerCase(),
    value,
    calls: functionsOf(value)
  });
  return picture === undefined
    ? undefined
    : svgOf({
        ...picture,
        scale
      });
}
