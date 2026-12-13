import { iconSvg } from "./svg.generated.ts";
import { PROPERTY_PREVIEWS } from "./tables.generated.ts";
import { drawingOf } from "./vendor.generated.ts";

/** A text color that reads on a dark and on a light editor: an image cannot inherit the editor's own. */
const NEUTRAL_FOREGROUND = "#8a8a8a";

/**
 * The picture of a keyword value of a property, as an SVG icon: `grab` of `cursor`, `flex` of `display`. A prefixed
 * spelling (`-webkit-grab`) takes the picture of its unprefixed twin.
 *
 * @example
 * keywordPicture({ property: "cursor", value: "-webkit-grab" }); // "<svg ...>"
 * @param options - The `property`, its `value` and the `foreground` color of the lines.
 * @returns The SVG, or `undefined` when the property or the value has no picture.
 */
export function keywordPicture({
  property,
  value,
  foreground = NEUTRAL_FOREGROUND
}: {
  property: string;
  value: string;
  foreground?: string | undefined;
}) {
  const drawings = PROPERTY_PREVIEWS.get(property);
  const drawing =
    drawings === undefined
      ? undefined
      : drawingOf({
          drawings,
          value
        });
  return drawing === undefined
    ? undefined
    : iconSvg({
        drawing,
        foreground
      });
}
