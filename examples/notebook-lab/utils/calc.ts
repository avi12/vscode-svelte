// The notebook's file format and arithmetic, with nothing of VS Code. A `*.calc` file holds one sum per line

const NUMBERS = /^\s*-?\d+(?:\.\d+)?(?:\s*\+\s*-?\d+(?:\.\d+)?)*\s*$/;

/** The cells of a file. */
export function parseCalc(text: string) {
  return text.split("\n").filter(line => line.trim() !== "");
}

/** The file holding these cells. */
export function formatCalc(cells: readonly string[]) {
  return `${cells.join("\n")}\n`;
}

/** The total of a line such as `1 + 2.5`, or `undefined` when it is no sum. */
export function evaluate(line: string) {
  if (!NUMBERS.test(line)) {
    return undefined;
  }

  return line.split("+").reduce((total, part) => total + Number(part), 0);
}
