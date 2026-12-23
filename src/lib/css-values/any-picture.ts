// The picture of a value the shared pictures do not read by themselves: one that `if()` chooses, and that of a custom
// property or of an `@function`, whose name does not say what it holds
import { isCssColor } from "#runtime/entrypoints/gutter/css-color.ts";
import { functionsOf, splitTopLevel } from "#runtime/shared/css-values/args.generated.ts";
import { valuePicture } from "#runtime/shared/css-values/picture.generated.ts";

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

/** The values the branches of an `if()` give; `none` has nothing to draw. */
function branchesOf(args: string) {
  const branches = splitTopLevel({
    text: args,
    separator: ";"
  });
  return branches
    .map(branch => {
      // `<condition>: <value>`; a condition has its own colons inside parentheses only
      const [, ...value] = splitTopLevel({
        text: branch,
        separator: ":"
      });
      return value.join(":");
    })
    .filter(value => value !== "" && value !== "none");
}

/** The values a declaration may have: itself, or each branch of its `if()` in the place of it. */
function choicesOf(value: string) {
  const choices: string[] = [];
  const open = [value];
  while (open.length > 0) {
    const next = open.shift() ?? "";
    const choice = functionsOf(next).find(({ name }) => name === "if");
    if (choice === undefined) {
      choices.push(next);
      continue;
    }

    const { args, start, end } = choice;
    open.unshift(...branchesOf(args).map(branch => `${next.slice(0, start)}${branch}${next.slice(end)}`));
  }
  return choices;
}

/** The properties whose pictures a value may have: its own, or for a value of any kind those it reads as. */
function propertiesOf({ property, value }: Drawn) {
  const isOfAnyKind = property.startsWith("--") || property === FUNCTION_RESULT;
  if (!isOfAnyKind) {
    return [property];
  }

  return ["background-image", "transition-timing-function", ...(isShadow(value) ? ["box-shadow"] : [])];
}

/** The picture of a declaration's value, or undefined when it has nothing to draw. */
export function anyPicture({ property, value, scale }: Drawn) {
  for (const choice of choicesOf(value)) {
    const candidates = propertiesOf({
      property,
      value: choice
    });
    for (const candidate of candidates) {
      const picture = valuePicture({
        property: candidate,
        value: choice,
        ...(scale === undefined ? {} : { scale })
      });
      if (picture !== undefined) {
        return picture;
      }
    }
  }
  return undefined;
}
