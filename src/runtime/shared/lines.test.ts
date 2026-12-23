import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { linesOf, onEachLine } from "./lines.ts";

/** Holds what `node:readline` splits at and JSON does not escape, and characters of two and of four bytes. */
const MESSAGE = JSON.stringify({ code: "const s = `a\u2028b\u2029c\r\n`; // é 😀" });
/** Sent with a line after it, and one that no `\n` ends. */
const LINES = [MESSAGE, "", "two", "rest"];

/** A pipe that hands over the lines a few bytes at a time. */
function pipe({ size }: { size: number }) {
  const input = new PassThrough();
  const bytes = Buffer.from(LINES.join("\n"));
  for (let start = 0; start < bytes.length; start += size) {
    input.write(bytes.subarray(start, start + size));
  }
  input.end();
  return input;
}

for (const size of [1, 3, 1000]) {
  test(`a line ends at \\n alone, also when it comes ${size} bytes at a time`, async () => {
    const heard: string[] = [];
    const input = pipe({ size });
    const ended = new Promise(resolve => {
      input.once("close", resolve);
    });
    onEachLine({
      input,
      onLine: line => heard.push(line)
    });
    await ended;
    assert.deepEqual(heard, LINES);
    assert.deepEqual(await Array.fromAsync(linesOf(pipe({ size }))), LINES);
  });
}
