import { splitTopLevel } from "./args.ts";

const AREA = {
  x: 20,
  y: 6,
  size: 28
};
const AXES = `<path d="M${AREA.x} ${AREA.y + AREA.size} H${AREA.x + AREA.size} M${AREA.x} ${AREA.y + AREA.size} V${AREA.y}" stroke="#808080" fill="none"/>`;
const CURVE = 'fill="none" stroke="#4a90d9" stroke-width="1.6"';
const POSITION_KEYWORDS = new Map([
  ["jump-start", "start"],
  ["start", "start"],
  ["jump-end", "end"],
  ["end", "end"],
  ["jump-none", "none"],
  ["jump-both", "both"]
]);

function pointOf({ x: fractionX, y: fractionY }: { x: number; y: number }) {
  return `${AREA.x + fractionX * AREA.size} ${AREA.y + AREA.size - fractionY * AREA.size}`;
}

const MAX_STEPS = 64;

function toNumber(text: string) {
  return Number.parseFloat(text);
}

function bezier(args: string) {
  const [startX, startY, endX, endY] = splitTopLevel({ text: args }).map(toNumber);
  const isComplete = [startX, startY, endX, endY].every(each => each !== undefined && !Number.isNaN(each));
  if (!isComplete) {
    return undefined;
  }

  const first = pointOf({
    x: startX ?? 0,
    y: startY ?? 0
  });
  const second = pointOf({
    x: endX ?? 0,
    y: endY ?? 0
  });
  const origin = pointOf({
    x: 0,
    y: 0
  });
  const target = pointOf({
    x: 1,
    y: 1
  });
  return { body: `${AXES}<path d="M${origin} C${first} ${second} ${target}" ${CURVE}/>` };
}

function stepCount({ kind, count }: { kind: string; count: number }) {
  if (kind === "none") {
    return count - 1;
  }

  return kind === "both" ? count + 1 : count;
}

function steps(args: string) {
  const [countText, position] = splitTopLevel({ text: args });
  const count = Math.floor(toNumber(countText ?? ""));
  const isValid = count >= 1 && count <= MAX_STEPS;
  if (!isValid) {
    return undefined;
  }

  const kind = POSITION_KEYWORDS.get(position ?? "end") ?? "end";
  const levels = stepCount({
    kind,
    count
  });
  const first = kind === "start" || kind === "both" ? 1 : 0;
  function levelOf(index: number) {
    return Math.min((index + first) / Math.max(levels, 1), 1);
  }
  function placeAt(spot: { x: number; y: number }) {
    return pointOf(spot);
  }
  let path = `M${placeAt({
    x: 0,
    y: 0
  })} L${placeAt({
    x: 0,
    y: levelOf(0)
  })}`;
  for (let index = 0; index < count; index++) {
    const time = (index + 1) / count;
    const next = index + 1 < count ? levelOf(index + 1) : 1;
    path += ` L${placeAt({
      x: time,
      y: levelOf(index)
    })} L${placeAt({
      x: time,
      y: next
    })}`;
  }

  return { body: `${AXES}<path d="${path}" ${CURVE}/>` };
}

/**
 * The picture of `cubic-bezier(x1, y1, x2, y2)` or `steps(count, position)`: progress over time, as the curve or
 * the staircase it makes.
 *
 * @example
 * easingPicture({ name: "cubic-bezier", args: "0.4, 0, 0.2, 1" }); // the curve of an ease-out
 * @param call - The function name and its raw arguments.
 * @returns The picture, or undefined when the function is not an easing or its arguments are not numbers.
 */
export function easingPicture({ name, args }: { name: string; args: string }) {
  if (name === "cubic-bezier") {
    return bezier(args);
  }

  return name === "steps" ? steps(args) : undefined;
}
