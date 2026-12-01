// What the examples' APIs all work on, with no VS Code API: a check is a line such as `2 + 3 = 5`

interface Operands {
  left: number;
  right: number;
}

/** What each operator of a check computes. */
const OPERATIONS: ReadonlyMap<string, (operands: Operands) => number> = new Map([
  ["+", ({ left, right }) => left + right],
  ["-", ({ left, right }) => left - right],
  ["*", ({ left, right }) => left * right],
  ["/", ({ left, right }) => left / right]
]);

const CHECK_LINE = /^\s*(-?\d+)\s*([-+*/])\s*(-?\d+)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/;

/** An evaluated check. */
export interface Check {
  readonly text: string;
  readonly expected: number;
  readonly actual: number;
}

/** The check `line` holds, evaluated; `undefined` for any other line. */
export function parseCheck(line: string) {
  const [, left, operator = "", right, expected] = CHECK_LINE.exec(line) ?? [];
  const operation = OPERATIONS.get(operator);
  if (operation === undefined) {
    return undefined;
  }

  return {
    text: line.trim(),
    expected: Number(expected),
    actual: operation({
      left: Number(left),
      right: Number(right)
    })
  } satisfies Check;
}

export function isPassing({ expected, actual }: Check) {
  return expected === actual;
}

/** One line of a report. */
export function describeCheck(check: Check) {
  return isPassing(check) ? `pass  ${check.text}` : `FAIL  ${check.text}  (it is ${check.actual})`;
}

/** What to say about a line that may not hold a check at all. */
export function answerFor(line: string) {
  const check = parseCheck(line);
  return check === undefined ? "Write a check such as `2 + 3 = 5`." : describeCheck(check);
}
