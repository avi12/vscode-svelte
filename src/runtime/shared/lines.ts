// The lines of a pipe that carries one message per line. Not `node:readline`: newer versions of Node also end a line at
// U+2028 and U+2029, which JSON leaves as they are inside a string, so a message that holds one would come cut in two

import type { Readable } from "node:stream";

/** Joins the pieces a pipe's text comes in, and splits it at each `\n`. */
function lineSplitter() {
  let pieces: string[] = [];
  return {
    /** The lines that `text` ends. */
    push(text: string) {
      const [end = "", ...starts] = text.split("\n");
      pieces.push(end);
      return starts.map(start => {
        const line = pieces.join("");
        pieces = [start];
        return line;
      });
    },
    /** What came after the last `\n`, when anything did. */
    rest() {
      const line = pieces.join("");
      pieces = [];
      return line === "" ? [] : [line];
    }
  };
}

/**
 * Calls `onLine` with each line of a pipe, as it comes.
 *
 * @example
 * onEachLine({ input: child.stdout, onLine: line => receive(JSON.parse(line)) });
 */
export function onEachLine({ input, onLine }: { input: Readable; onLine: (line: string) => void }) {
  const splitter = lineSplitter();
  // A character may come in two pieces, which the stream puts together
  input.setEncoding("utf8");
  input.on("data", (text: string) => {
    for (const line of splitter.push(text)) {
      onLine(line);
    }
  });
  input.on("end", () => {
    for (const line of splitter.rest()) {
      onLine(line);
    }
  });
}

/**
 * The lines of a pipe, for a reader that is done with one before it takes the next.
 * @yields Each line, without its `\n`.
 */
export async function* linesOf(input: Readable) {
  const splitter = lineSplitter();
  for await (const text of input.setEncoding("utf8")) {
    yield* splitter.push(String(text));
  }
  yield* splitter.rest();
}
