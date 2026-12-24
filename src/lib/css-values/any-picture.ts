// The picture of a value the shared pictures do not draw by themselves: that of a custom property or of an `@function`,
// whose name does not say what it holds
import { isCssColor } from "#runtime/entrypoints/gutter/css-color.ts";
import { valuePicture } from "#runtime/shared/css-values/picture.generated.ts";
import { functionsOf, splitTopLevel } from "#runtime/shared/css-values/syntax/split.generated.ts";

/** A property and its value, and the scale of the drawing. */
interface Drawn {
  property: string;
  value: string;
  scale?: number | undefined;
}

const LENGTH = /^-?[\d.]+[a-z]*$/iu;
const INSET = "inset";
/** The descriptor of `@function` that gives its value. */
const FUNCTION_RESULT = "result";
const MATH = /^(?:calc|min|max|clamp|round|mod|rem|abs|sign)\(/iu;
/** Two offsets, then a blur and a spread. */
const FEWEST_LENGTHS = 2;
const MOST_LENGTHS = 4;

/** Whether a value is a list of shadows with a color or `inset`; bare lengths may be a margin as well. */
function isShadow(value: string) {
  return splitTopLevel({ text: value }).every(layer => {
    const words = splitTopLevel({
      text: layer,
      separator: " "
    });
    const lengths = words.filter(word => LENGTH.test(word));
    const others = words.filter(word => !LENGTH.test(word) && word.toLowerCase() !== INSET);
    const isInset = lengths.length + others.length < words.length;
    const isColored = others.length === 1 && others.every(word => isCssColor(word) && !MATH.test(word));
    const hasOffsets = lengths.length >= FEWEST_LENGTHS && lengths.length <= MOST_LENGTHS;
    return hasOffsets && (isColored || (isInset && others.length === 0));
  });
}

/** Whether a value, or with one of the branches of its `if()` in the place of it, is a list of shadows. */
function mayBeShadow(value: string) {
  const pending = [value];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const choice = functionsOf(next).find(({ name }) => name === "if");
    if (choice === undefined) {
      if (isShadow(next)) {
        return true;
      }

      continue;
    }

    const [before, after] = [next.slice(0, choice.start), next.slice(choice.end)];
    const branches = splitTopLevel({
      text: choice.args,
      separator: ";"
    }).map(branch => {
      // `<condition>: <value>`; a condition has its own colons inside parentheses only
      const [, ...chosen] = splitTopLevel({
        text: branch,
        separator: ":"
      });
      return `${before}${chosen.join(":")}${after}`;
    });
    pending.push(...branches);
  }

  return false;
}

/** The properties whose pictures a value may have: its own, or for a value of any kind those it reads as. */
function propertiesOf({ property, value }: Drawn) {
  const isOfAnyKind = property.startsWith("--") || property === FUNCTION_RESULT;
  if (!isOfAnyKind) {
    return [property];
  }

  return ["background-image", "transition-timing-function", ...(mayBeShadow(value) ? ["box-shadow"] : [])];
}

/** The picture of a declaration's value, or undefined when it has nothing to draw. */
export function anyPicture({ property, value, scale }: Drawn) {
  const candidates = propertiesOf({
    property,
    value
  });
  for (const candidate of candidates) {
    const picture = valuePicture({
      property: candidate,
      value,
      ...(scale === undefined ? {} : { scale })
    });
    if (picture !== undefined) {
      return picture;
    }
  }
  return undefined;
}
