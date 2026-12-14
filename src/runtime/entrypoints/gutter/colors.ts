// The colour squares of `defineColors`: VS Code's `DocumentColorProvider`, which draws a square before each colour and
// opens its picker; the picked colour is written as `present` answers, else as hex
import type { Color } from "vscode";

import type { Register } from "#runtime/entrypoints/registrations.ts";

const HEX_BYTE = 255;
const HEX_RADIX = 16;
const SHORT_HEX = 3;
const SHORT_HEX_ALPHA = 4;
const LONG_HEX = 6;
const LONG_HEX_ALPHA = 8;

/** The channels of `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`, each from 0 to 1; `undefined` for other text. */
export function parseHex(hex: string) {
  const digits = hex.replace(/^#/u, "");
  if (!/^[\da-f]+$/iu.test(digits)) {
    return undefined;
  }

  const isShort = digits.length === SHORT_HEX || digits.length === SHORT_HEX_ALPHA;
  const isLong = digits.length === LONG_HEX || digits.length === LONG_HEX_ALPHA;
  if (!isShort && !isLong) {
    return undefined;
  }

  const pairs = isShort ? [...digits].map(digit => digit + digit) : (digits.match(/../gu) ?? []);
  const [red = 0, green = 0, blue = 0, alpha = HEX_BYTE] = pairs.map(pair => Number.parseInt(pair, HEX_RADIX));
  return {
    red: red / HEX_BYTE,
    green: green / HEX_BYTE,
    blue: blue / HEX_BYTE,
    alpha: alpha / HEX_BYTE
  };
}

/** A colour as `#rrggbb`, or `#rrggbbaa` when it is not opaque. */
export function formatHex({ red, green, blue, alpha }: Pick<Color, "red" | "green" | "blue" | "alpha">) {
  const channels = alpha < 1 ? [red, green, blue, alpha] : [red, green, blue];
  const hex = channels
    .map(channel =>
      Math.round(channel * HEX_BYTE)
        .toString(HEX_RADIX)
        .padStart(2, "0")
    )
    .join("");
  return `#${hex}` as const;
}

const ALL_FILES = [{ pattern: "**" }];

/** Registers an entrypoint that shows colour squares with a picker. */
export function colors({
  vscode,
  definition: { selector = ALL_FILES, run, present }
}: Parameters<Register<"colors">>[0]) {
  return vscode.languages.registerColorProvider(selector, {
    async provideDocumentColors(document) {
      const found = await run(document);
      return found.flatMap(({ start, end, color }) => {
        const channels = parseHex(color);
        if (!channels) {
          return [];
        }

        const range = new vscode.Range(document.positionAt(start), document.positionAt(end));
        return [
          new vscode.ColorInformation(
            range,
            new vscode.Color(channels.red, channels.green, channels.blue, channels.alpha)
          )
        ];
      });
    },
    async provideColorPresentations(color, { document, range }) {
      const hex = formatHex(color);
      const start = document.offsetAt(range.start);
      const end = document.offsetAt(range.end);
      const label =
        (await present?.({
          document,
          start,
          end,
          color: hex
        })) ?? hex;
      return [new vscode.ColorPresentation(label)];
    }
  });
}
