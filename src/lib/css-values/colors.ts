/** A color as red, green, blue (0 to 255) and alpha (0 to 1). */
export type Rgba = readonly [number, number, number, number];

const HEX = /^#(?<digits>[\da-f]{3,8})$/iu;
const FUNCTION = /^(?<name>rgba?|hsla?)\((?<body>[^)]*)\)$/iu;
const FULL = 255;
const DEGREES_PER_SECTOR = 30;
const SECTORS = 12;
const ALPHA_INDEX = 3;
const RED_OFFSET = 0;
const GREEN_OFFSET = 8;
const BLUE_OFFSET = 4;
const SHORT_HEX = 4;
const HEX_LENGTHS = [3, 4, 6, 8];
const MID_SECTOR = 3;
const TOP_SECTOR = 9;
const PERCENT = 100;

function channel({ text, scale }: { text: string | undefined; scale: number }) {
  const raw = text ?? "0";
  return raw.endsWith("%") ? (Number.parseFloat(raw) / PERCENT) * scale : Number.parseFloat(raw);
}

function hslToRgb({ hue, saturation, lightness }: { hue: number; saturation: number; lightness: number }) {
  const chroma = saturation * Math.min(lightness, 1 - lightness);
  function levelAt(offset: number) {
    const sector = (offset + hue / DEGREES_PER_SECTOR) % SECTORS;
    return lightness - chroma * Math.max(-1, Math.min(sector - MID_SECTOR, TOP_SECTOR - sector, 1));
  }
  return [levelAt(RED_OFFSET) * FULL, levelAt(GREEN_OFFSET) * FULL, levelAt(BLUE_OFFSET) * FULL] as const;
}

/**
 * A color as red, green, blue (0 to 255) and alpha (0 to 1), for `#hex`, `rgb()` and `hsl()` colors; undefined for
 * every other form (names, `oklch()`, `var()`), which a picture then draws as written.
 *
 * @example
 * parseColor("#ff000080"); // [255, 0, 0, 0.5019607843137255]
 * @param text - The color as written.
 * @returns The channels, or undefined when the form is not read.
 */
export function parseColor(text: string) {
  const digits = HEX.exec(text.trim())?.groups?.["digits"];
  if (digits !== undefined && HEX_LENGTHS.includes(digits.length)) {
    const full = digits.length <= SHORT_HEX ? [...digits].map(each => each + each).join("") : digits;
    const [red = 0, green = 0, blue = 0, alpha = FULL] = (full.match(/../gu) ?? []).map(pair =>
      Number.parseInt(pair, 16)
    );
    return [red, green, blue, alpha / FULL] as const;
  }

  const call = FUNCTION.exec(text.trim())?.groups;
  if (call === undefined) {
    return undefined;
  }

  const values = (call["body"] ?? "").split(/[\s,/]+/u).filter(Boolean);
  const alpha =
    values[ALPHA_INDEX] === undefined
      ? 1
      : channel({
          text: values[ALPHA_INDEX],
          scale: 1
        });
  if ((call["name"] ?? "").toLowerCase().startsWith("rgb")) {
    return [
      channel({
        text: values[0],
        scale: FULL
      }),
      channel({
        text: values[1],
        scale: FULL
      }),
      channel({
        text: values[2],
        scale: FULL
      }),
      alpha
    ] as const;
  }

  const [red, green, blue] = hslToRgb({
    hue: Number.parseFloat(values[0] ?? "0"),
    saturation: channel({
      text: values[1],
      scale: 1
    }),
    lightness: channel({
      text: values[2],
      scale: 1
    })
  });
  return [red, green, blue, alpha] as const;
}

/** The color a fraction of the way from one color to another. */
export function mixColors({ from, to, fraction }: { from: Rgba; to: Rgba; fraction: number }) {
  function blend(index: 0 | 1 | 2 | typeof ALPHA_INDEX) {
    return from[index] + (to[index] - from[index]) * fraction;
  }
  return [blend(0), blend(1), blend(2), blend(ALPHA_INDEX)] as const;
}

/** A color as an `rgba()` text an SVG paint reads. */
export function rgbaText([red, green, blue, alpha]: Rgba) {
  return `rgba(${Math.round(red)},${Math.round(green)},${Math.round(blue)},${alpha})`;
}
