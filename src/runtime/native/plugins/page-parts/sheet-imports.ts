// The files that a stylesheet's `@import` rules name beside it, which Vite puts into it
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const IMPORTED = /@import\s+(?:url\(\s*)?["']?(?<sheet>[^"')\s;]+)/gu;
/** An address that is no file beside the sheet: a full URL, or one from the root of a server. */
const ELSEWHERE = /^(?:[a-z][a-z\d+.-]*:|\/)/iu;

/** The files a stylesheet is made of, its own among them, and those that it names but that are not there. */
export function sheetsOf(file: string) {
  const present = new Set([file]);
  const missing = new Set<string>();
  for (const sheet of present) {
    for (const { groups } of readFileSync(sheet, "utf8").matchAll(IMPORTED)) {
      const name = groups?.["sheet"] ?? "";
      if (ELSEWHERE.test(name)) {
        continue;
      }

      const imported = path.resolve(path.dirname(sheet), name);
      (existsSync(imported) ? present : missing).add(imported);
    }
  }
  return {
    present: [...present],
    missing: [...missing]
  };
}
