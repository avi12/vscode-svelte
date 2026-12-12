import { splitTopLevel } from "./args.ts";
import { HEIGHT, nextId, WIDTH } from "./canvas.ts";

const BOX = {
  x: 16,
  y: 10,
  width: 32,
  height: 20
};
const BOX_FILL = "#4a90d9";
const PERCENT = 100;
const MATRIX_VALUES = 6;
const HALF = 0.5;
const DOT_OFFSET_X = 8;
const DOT_OFFSET_Y = 10;
const FULL_TURN = 360;
const UNIT_TO_DEGREES = new Map([
  ["deg", 1],
  ["grad", 0.9],
  ["rad", 180 / Math.PI],
  ["turn", FULL_TURN]
]);

function box(extra = "") {
  return `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.width}" height="${BOX.height}" fill="${BOX_FILL}" ${extra}/>`;
}

function degrees(text: string | undefined) {
  const match = /^(?<amount>-?[\d.]+)(?<unit>[a-z]*)$/iu.exec((text ?? "").trim())?.groups;
  return (
    Number.parseFloat(match?.["amount"] ?? "0") * (UNIT_TO_DEGREES.get((match?.["unit"] ?? "deg").toLowerCase()) ?? 1)
  );
}

function pixels(text: string | undefined) {
  return Number.parseFloat(text ?? "0") || 0;
}

/**
 * The picture of a `box-shadow` or `text-shadow` value: a box with each shadow of the list behind it, offset, blurred
 * and colored; an `inset` shadow is drawn as the same blur inside the box.
 *
 * @example
 * shadowPicture("0 4px 8px rgba(0,0,0,.4)"); // { defs, body } of a box with a soft shadow below it
 * @param value - The declaration value.
 * @returns The picture.
 */
export function shadowPicture(value: string) {
  const layers = splitTopLevel({ text: value }).slice(0, 4).reverse();
  const shadows = layers.map(layer => {
    const isInset = /\binset\b/iu.test(layer);
    const lengths = layer.replace(/\binset\b/giu, "").match(/-?[\d.]+(?:px)?(?=\s|$)/gu) ?? [];
    const color =
      layer
        .replace(/\binset\b/giu, "")
        .replace(/(?:^|\s)-?[\d.]+(?:px)?(?=\s|$)/gu, "")
        .trim() || "rgba(0,0,0,.5)";
    const [offsetX, offsetY, blur, spread] = lengths.map(pixels);
    return {
      isInset,
      offsetX: offsetX ?? 0,
      offsetY: offsetY ?? 0,
      blur: blur ?? 0,
      spread: spread ?? 0,
      color,
      id: nextId("s")
    };
  });
  const defs = shadows
    .map(
      ({ id, blur }) =>
        `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${blur / 2}"/></filter>`
    )
    .join("");
  const outer = shadows
    .filter(shadow => !shadow.isInset)
    .map(
      ({ id, offsetX, offsetY, spread, color }) =>
        `<rect x="${BOX.x + offsetX - spread}" y="${BOX.y + offsetY - spread}" width="${BOX.width + spread * 2}" height="${BOX.height + spread * 2}" fill="${color}" filter="url(#${id})"/>`
    )
    .join("");
  const clip = nextId("p");
  const inner = shadows
    .filter(shadow => shadow.isInset)
    .map(
      ({ id, offsetX, offsetY, spread, color }) =>
        `<g clip-path="url(#${clip})"><path fill-rule="evenodd" fill="${color}" filter="url(#${id})" d="M0 0H${WIDTH}V${HEIGHT}H0Z M${BOX.x + offsetX + spread} ${BOX.y + offsetY + spread}h${BOX.width - spread * 2}v${BOX.height - spread * 2}h${-(BOX.width - spread * 2)}Z"/></g>`
    )
    .join("");
  return {
    defs: `${defs}<clipPath id="${clip}"><rect x="${BOX.x}" y="${BOX.y}" width="${BOX.width}" height="${BOX.height}"/></clipPath>`,
    body: `${outer}${box()}${inner}`
  };
}

function transformOf({ name, args }: { name: string; args: readonly string[] }) {
  const [first, second] = args;
  switch (name) {
    case "translate":
      return `translate(${pixels(first)} ${pixels(second)})`;
    case "translatex":
      return `translate(${pixels(first)} 0)`;
    case "translatey":
      return `translate(0 ${pixels(first)})`;
    case "rotate":
    case "rotatez":
      return `rotate(${degrees(first)})`;
    case "scale":
      return `scale(${first ?? 1} ${second ?? first ?? 1})`;
    case "scalex":
      return `scale(${first ?? 1} 1)`;
    case "scaley":
      return `scale(1 ${first ?? 1})`;
    case "skew":
      return `skewX(${degrees(first)}) skewY(${degrees(second ?? "0")})`;
    case "skewx":
      return `skewX(${degrees(first)})`;
    case "skewy":
      return `skewY(${degrees(first)})`;
    case "matrix":
      return `matrix(${args.slice(0, MATRIX_VALUES).join(" ")})`;
    default:
      return "";
  }
}

/**
 * The picture of a `transform` value: the box before it, faint, and after it, around the box's middle. Functions of
 * three dimensions and `perspective()` are left out of the picture.
 *
 * @example
 * transformPicture([{ name: "rotate", args: "20deg" }]); // the box tilted twenty degrees over its faint outline
 * @param calls - The transform functions in order, each with its raw arguments.
 * @returns The picture.
 */
export function transformPicture(
  calls: readonly {
    name: string;
    args: string;
  }[]
) {
  const middleX = BOX.x + BOX.width / 2;
  const middleY = BOX.y + BOX.height / 2;
  const written = calls
    .map(({ name, args }) =>
      transformOf({
        name,
        args: splitTopLevel({
          text: args,
          separator: ","
        }).flatMap(part => part.split(/\s+/u))
      })
    )
    .join(" ");
  return {
    body: `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.width}" height="${BOX.height}" fill="none" stroke="#808080" stroke-dasharray="2 2"/><g transform="translate(${middleX} ${middleY}) ${written} translate(${-middleX} ${-middleY})">${box('fill-opacity=".85"')}</g>`
  };
}

function amountOf({ text, fallback }: { text: string | undefined; fallback: number }) {
  if (text === undefined || text === "") {
    return fallback;
  }

  return text.endsWith("%") ? Number.parseFloat(text) / PERCENT : Number.parseFloat(text);
}

function filterPrimitive({ name, args }: { name: string; args: string }) {
  const amount = amountOf({
    text: args.trim(),
    fallback: 1
  });
  switch (name) {
    case "blur":
      return `<feGaussianBlur stdDeviation="${pixels(args) / 2}"/>`;
    case "brightness":
      return `<feComponentTransfer><feFuncR type="linear" slope="${amount}"/><feFuncG type="linear" slope="${amount}"/><feFuncB type="linear" slope="${amount}"/></feComponentTransfer>`;
    case "contrast":
      return `<feComponentTransfer><feFuncR type="linear" slope="${amount}" intercept="${HALF - amount / 2}"/><feFuncG type="linear" slope="${amount}" intercept="${HALF - amount / 2}"/><feFuncB type="linear" slope="${amount}" intercept="${HALF - amount / 2}"/></feComponentTransfer>`;
    case "grayscale":
      return `<feColorMatrix type="saturate" values="${
        1 -
        Math.min(
          amountOf({
            text: args.trim(),
            fallback: 1
          }),
          1
        )
      }"/>`;
    case "saturate":
      return `<feColorMatrix type="saturate" values="${amount}"/>`;
    case "hue-rotate":
      return `<feColorMatrix type="hueRotate" values="${degrees(args)}"/>`;
    case "opacity":
      return `<feComponentTransfer><feFuncA type="linear" slope="${amount}"/></feComponentTransfer>`;
    case "invert":
      return `<feComponentTransfer><feFuncR type="table" tableValues="${amount} ${1 - amount}"/><feFuncG type="table" tableValues="${amount} ${1 - amount}"/><feFuncB type="table" tableValues="${amount} ${1 - amount}"/></feComponentTransfer>`;
    case "sepia":
      return '<feColorMatrix type="matrix" values="0.393 0.769 0.189 0 0 0.349 0.686 0.168 0 0 0.272 0.534 0.131 0 0 0 0 0 1 0"/>';
    case "drop-shadow": {
      const [offsetX, offsetY, blur] = args.match(/-?[\d.]+(?:px)?(?=\s|$)/gu)?.map(pixels) ?? [];
      return `<feDropShadow dx="${offsetX ?? 0}" dy="${offsetY ?? 0}" stdDeviation="${(blur ?? 0) / 2}" flood-opacity=".6"/>`;
    }
    default:
      return "";
  }
}

/**
 * The picture of a `filter` or `backdrop-filter` value: a blue box with the filter functions applied in order
 * (`blur`, `brightness`, `contrast`, `grayscale`, `saturate`, `hue-rotate`, `opacity`, `invert`, `sepia`,
 * `drop-shadow`).
 *
 * @example
 * filterPicture([{ name: "blur", args: "2px" }]); // the box, blurred
 * @param calls - The filter functions in order, each with its raw arguments.
 * @returns The picture.
 */
export function filterPicture(
  calls: readonly {
    name: string;
    args: string;
  }[]
) {
  const id = nextId("f");
  const primitives = calls.map(filterPrimitive).join("");
  return {
    defs: `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${primitives}</filter>`,
    body: `<g filter="url(#${id})">${box()}<circle cx="${BOX.x + DOT_OFFSET_X}" cy="${BOX.y + DOT_OFFSET_Y}" r="5" fill="#f5c542"/></g>`
  };
}

function atPercent({ text, size }: { text: string | undefined; size: number }) {
  if (text === undefined) {
    return size / 2;
  }

  return text.endsWith("%") ? (Number.parseFloat(text) / PERCENT) * size : pixels(text);
}

function shapeOf({ name, args }: { name: string; args: string }) {
  const [shape = ""] = splitTopLevel({
    text: args,
    separator: "|"
  });
  const place = /\bat\s+(?<x>\S+)(?:\s+(?<y>\S+))?/iu.exec(shape)?.groups;
  const [centerX, centerY] = [
    BOX.x +
      atPercent({
        text: place?.["x"] ?? "50%",
        size: BOX.width
      }),
    BOX.y +
      atPercent({
        text: place?.["y"] ?? "50%",
        size: BOX.height
      })
  ];
  switch (name) {
    case "circle": {
      const radius = shape.match(/^\s*(?<r>[\d.]+(?:%|px))/u)?.groups?.["r"];
      return `<circle cx="${centerX}" cy="${centerY}" r="${
        radius === undefined
          ? Math.min(BOX.width, BOX.height) / 2
          : atPercent({
              text: radius,
              size: Math.min(BOX.width, BOX.height)
            })
      }"/>`;
    }
    case "ellipse": {
      const [radiusX, radiusY] = shape.match(/[\d.]+(?:%|px)/gu) ?? [];
      return `<ellipse cx="${centerX}" cy="${centerY}" rx="${atPercent({
        text: radiusX ?? "50%",
        size: BOX.width
      })}" ry="${atPercent({
        text: radiusY ?? "50%",
        size: BOX.height
      })}"/>`;
    }
    case "inset": {
      const [top = "0", right = top, bottom = top, left = right] = (shape.split(/\s+round\s+/iu)[0] ?? "")
        .trim()
        .split(/\s+/u);
      const [topSize, rightSize, bottomSize, leftSize] = [
        atPercent({
          text: top,
          size: BOX.height
        }),
        atPercent({
          text: right,
          size: BOX.width
        }),
        atPercent({
          text: bottom,
          size: BOX.height
        }),
        atPercent({
          text: left,
          size: BOX.width
        })
      ];
      return `<rect x="${BOX.x + leftSize}" y="${BOX.y + topSize}" width="${Math.max(BOX.width - leftSize - rightSize, 0)}" height="${Math.max(BOX.height - topSize - bottomSize, 0)}"/>`;
    }
    case "polygon": {
      const points = splitTopLevel({ text: args })
        .filter(point => /^[-\d.]/u.test(point))
        .map(point => {
          const [pointX, pointY] = point.split(/\s+/u);
          return `${
            BOX.x +
            atPercent({
              text: pointX,
              size: BOX.width
            })
          },${
            BOX.y +
            atPercent({
              text: pointY,
              size: BOX.height
            })
          }`;
        });
      return `<polygon points="${points.join(" ")}"/>`;
    }
    default:
      return "";
  }
}

/**
 * The picture of a `clip-path` value (`circle()`, `ellipse()`, `inset()`, `polygon()`): the box faint, with the part
 * the shape keeps solid.
 *
 * @example
 * clipPathPicture({ name: "circle", args: "40% at 50% 50%" }); // a circle cut from the box
 * @param shape - The shape function with its raw arguments.
 * @returns The picture.
 */
export function clipPathPicture(shape: { name: string; args: string }) {
  const id = nextId("p");
  return {
    defs: `<clipPath id="${id}">${shapeOf(shape)}</clipPath>`,
    body: `${box('fill-opacity=".2"')}<g clip-path="url(#${id})">${box()}</g>`
  };
}
