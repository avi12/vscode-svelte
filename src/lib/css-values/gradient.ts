import { splitTopLevel } from "./args.ts";
import { HEIGHT, nextId, WIDTH } from "./canvas.ts";
import { mixColors, parseColor, rgbaText } from "./colors.ts";
import type { Rgba } from "./colors.ts";

const WEDGES = 72;
const PERCENT = 100;
const FULL_TURN = 360;
const HALF_TURN = 180;
const TO_SIDES = new Map([
  ["top", 0],
  ["right", 90],
  ["bottom", 180],
  ["left", 270]
]);
const ANGLE = /^(?<amount>-?[\d.]+)(?<unit>deg|grad|rad|turn)?$/iu;
const UNIT_TO_DEGREES = new Map([
  ["deg", 1],
  ["grad", 0.9],
  ["rad", HALF_TURN / Math.PI],
  ["turn", FULL_TURN]
]);

interface Stop {
  color: string;
  offset: number;
}

function angleOf(text: string) {
  const groups = ANGLE.exec(text.trim())?.groups;
  if (groups === undefined) {
    return undefined;
  }

  return (
    Number.parseFloat(groups["amount"] ?? "0") * (UNIT_TO_DEGREES.get((groups["unit"] ?? "deg").toLowerCase()) ?? 1)
  );
}

function isStop(part: string) {
  return !/^(?:to |circle|ellipse|closest|farthest|from |at |in )/iu.test(part) && angleOf(part) === undefined;
}

const POSITION = /\s+(?<position>-?[\d.]+(?:%|deg|px|turn)?)$/u;
const MAX_POSITIONS = 2;

// A stop is a color with up to two positions; those without a position share the space between their neighbours
function stopsOf(parts: readonly string[]) {
  const raw = parts.filter(isStop).flatMap(part => {
    const positions: string[] = [];
    let color = part;
    for (let count = 0; count < MAX_POSITIONS; count++) {
      const found = POSITION.exec(color);
      if (found === null) {
        break;
      }

      positions.unshift(found.groups?.["position"] ?? "");
      color = color.slice(0, found.index);
    }

    return positions.length === 0
      ? [
          {
            color,
            at: ""
          }
        ]
      : positions.map(position => ({
          color,
          at: position
        }));
  });
  const last = Math.max(raw.length - 1, 1);
  return raw.map(({ color, at }, index) => {
    const parsed = Number.parseFloat(at);
    function fractionOf() {
      if (Number.isNaN(parsed)) {
        return index / last;
      }

      return at.endsWith("%") ? parsed / PERCENT : parsed / FULL_TURN;
    }
    const fraction = fractionOf();
    return {
      color,
      offset: Math.min(Math.max(fraction, 0), 1)
    };
  });
}

function stopMarkup(stops: readonly Stop[]) {
  return stops.map(({ color, offset }) => `<stop offset="${offset}" stop-color="${color}"/>`).join("");
}

function linearAngle(first: string | undefined) {
  const head = (first ?? "").trim().toLowerCase();
  const angle = angleOf(head);
  if (angle !== undefined) {
    return angle;
  }

  const [vertical, horizontal] = head.replace(/^to\s+/u, "").split(/\s+/u);
  const isSide = head.startsWith("to ") && horizontal === undefined;
  if (isSide) {
    return TO_SIDES.get(vertical ?? "bottom") ?? HALF_TURN;
  }

  if (!head.startsWith("to ")) {
    return HALF_TURN;
  }

  const slope = (Math.atan2(HEIGHT, WIDTH) * HALF_TURN) / Math.PI;
  const isTop = vertical === "top" || horizontal === "top";
  const isRight = vertical === "right" || horizontal === "right";
  if (isTop) {
    return isRight ? slope : FULL_TURN - slope;
  }

  return isRight ? HALF_TURN - slope : HALF_TURN + slope;
}

function linear({ parts, isRepeating }: { parts: readonly string[]; isRepeating: boolean }) {
  const id = nextId("g");
  const radians = (linearAngle(parts[0]) * Math.PI) / HALF_TURN;
  const half = (Math.abs(WIDTH * Math.sin(radians)) + Math.abs(HEIGHT * Math.cos(radians))) / 2;
  const [centerX, centerY] = [WIDTH / 2, HEIGHT / 2];
  const stops = stopsOf(parts);
  const span = isRepeating ? Math.max(stops.at(-1)?.offset ?? 1, 0.01) : 1;
  const scaled = stops.map(stop => ({
    ...stop,
    offset: stop.offset / span
  }));
  const endX = centerX + Math.sin(radians) * half;
  const endY = centerY - Math.cos(radians) * half;
  const startX = centerX - Math.sin(radians) * half;
  const startY = centerY + Math.cos(radians) * half;
  const spread = isRepeating ? "repeat" : "pad";
  const defs = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${startX}" y1="${startY}" x2="${endX}" y2="${endY}" spreadMethod="${spread}">${stopMarkup(isRepeating ? scaled : stops)}</linearGradient>`;
  return {
    defs,
    body: `<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#${id})"/>`
  };
}

function coordinateOf({ value, size }: { value: string; size: number }) {
  if (value.endsWith("%")) {
    return (Number.parseFloat(value) / PERCENT) * size;
  }

  const keywords = new Map([
    ["left", 0],
    ["top", 0],
    ["center", size / 2],
    ["right", size],
    ["bottom", size]
  ]);
  return keywords.get(value) ?? size / 2;
}

function positionOf(text: string | undefined) {
  const [first = "50%", second = "50%"] = (text ?? "").trim().split(/\s+/u);
  const isVerticalFirst = first === "top" || first === "bottom";
  const [horizontal, vertical] = isVerticalFirst ? [second, first] : [first, second];
  return {
    x: coordinateOf({
      value: horizontal,
      size: WIDTH
    }),
    y: coordinateOf({
      value: vertical,
      size: HEIGHT
    })
  };
}

function radial({ parts, isRepeating }: { parts: readonly string[]; isRepeating: boolean }) {
  const id = nextId("g");
  const head = parts.find(part => !isStop(part)) ?? "";
  const center = positionOf(/\bat\s+(?<place>.+)$/iu.exec(head)?.groups?.["place"]);
  const radius = Math.hypot(Math.max(center.x, WIDTH - center.x), Math.max(center.y, HEIGHT - center.y));
  const stops = stopsOf(parts);
  const span = isRepeating ? Math.max(stops.at(-1)?.offset ?? 1, 0.01) : 1;
  const scaled = isRepeating
    ? stops.map(stop => ({
        ...stop,
        offset: stop.offset / span
      }))
    : stops;
  const isCircle = !/ellipse/iu.test(head) && /circle/iu.test(head);
  const stretch = isCircle
    ? ""
    : ` gradientTransform="translate(${center.x} ${center.y}) scale(${WIDTH / HEIGHT} 1) translate(${-center.x} ${-center.y})"`;
  const defs = `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${center.x}" cy="${center.y}" r="${isCircle ? radius : radius / (WIDTH / HEIGHT)}"${stretch} spreadMethod="${isRepeating ? "repeat" : "pad"}">${stopMarkup(scaled)}</radialGradient>`;
  return {
    defs,
    body: `<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#${id})"/>`
  };
}

function colorAt({
  stops,
  fraction
}: {
  stops: readonly {
    color: Rgba;
    offset: number;
  }[];
  fraction: number;
}) {
  const after = stops.findIndex(stop => stop.offset >= fraction);
  if (after <= 0) {
    return (stops[Math.max(after, 0)] ?? stops[0])?.color ?? [0, 0, 0, 0];
  }

  const before = stops[after - 1];
  const next = stops[after];
  if (before === undefined || next === undefined) {
    return stops.at(-1)?.color ?? [0, 0, 0, 0];
  }

  const width = next.offset - before.offset;
  return mixColors({
    from: before.color,
    to: next.color,
    fraction: width === 0 ? 1 : (fraction - before.offset) / width
  });
}

function conic({ parts }: { parts: readonly string[] }) {
  const head = parts.find(part => !isStop(part)) ?? "";
  const from = Number.parseFloat(/from\s+(?<angle>-?[\d.]+)/iu.exec(head)?.groups?.["angle"] ?? "0");
  const center = positionOf(/\bat\s+(?<place>.+)$/iu.exec(head)?.groups?.["place"]);
  const stops = stopsOf(parts).flatMap(({ color, offset }) => {
    const parsed = parseColor(color);
    return parsed === undefined
      ? []
      : [
          {
            color: parsed,
            offset
          }
        ];
  });
  if (stops.length === 0) {
    return { body: "" };
  }

  const reach = WIDTH + HEIGHT;
  const wedges = Array.from({ length: WEDGES }, (_unused, index) => {
    const [start, end] = [index, index + 1].map(each => ((from + (each / WEDGES) * FULL_TURN) * Math.PI) / HALF_TURN);
    function point(angle: number | undefined) {
      return `${center.x + Math.sin(angle ?? 0) * reach} ${center.y - Math.cos(angle ?? 0) * reach}`;
    }
    const color = rgbaText(
      colorAt({
        stops,
        fraction: (index + 0.5) / WEDGES
      })
    );
    return `<path d="M${center.x} ${center.y} L${point(start)} L${point(end)}Z" fill="${color}" stroke="${color}" stroke-width=".3"/>`;
  }).join("");
  const id = nextId("k");
  return {
    defs: `<clipPath id="${id}"><rect width="${WIDTH}" height="${HEIGHT}"/></clipPath>`,
    body: `<g clip-path="url(#${id})">${wedges}</g>`
  };
}

/**
 * The picture of a `linear-gradient()`, `radial-gradient()`, `conic-gradient()` or a `repeating-` one, given the
 * function name and its arguments. Linear and radial ones are real SVG gradients; a conic one is drawn from wedges,
 * mixing the stops written as `#hex`, `rgb()` or `hsl()`.
 *
 * @example
 * gradientPicture({ name: "linear-gradient", args: "90deg, red, blue" }); // { defs, body } of a red-to-blue fill
 * @param options - The function `name` and its `args` text.
 * @returns The picture, or undefined for a function that is not a gradient.
 */
export function gradientPicture({ name, args }: { name: string; args: string }) {
  const parts = splitTopLevel({ text: args });
  const isRepeating = name.startsWith("repeating-");
  const kind = name.replace(/^repeating-/u, "");
  if (kind === "linear-gradient") {
    return linear({
      parts,
      isRepeating
    });
  }

  if (kind === "radial-gradient") {
    return radial({
      parts,
      isRepeating
    });
  }

  return kind === "conic-gradient" ? conic({ parts }) : undefined;
}
