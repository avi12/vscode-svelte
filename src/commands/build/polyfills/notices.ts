// The licences of the packages that the large polyfills are made of: each asks to go wherever its code does. They are
// put into the finished file that holds the code, as a comment of the kind that every minifier keeps
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

/** The folder of such a package in the id of a module. The one with `Temporal`'s types brings no code into a bundle. */
const PACKAGE =
  /(?<folder>[^\0]*[\\/]node_modules[\\/](?:temporal-polyfill|temporal-utils|@petamoriken[\\/]float16))[\\/]/u;

const LICENCE = "LICENSE";

const manifestSchema = z.object({
  name: z.string(),
  version: z.string()
});

function titleOf(folder: string) {
  const { name, version } = manifestSchema.parse(JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")));
  return `${name} ${version}`;
}

/** The comment for a file made of these modules: the licence of each such package, one text once. Empty without any. */
export function noticeOf(moduleIds: readonly string[]) {
  const folders = new Set(moduleIds.flatMap(id => PACKAGE.exec(id)?.groups?.["folder"] ?? []));
  // A project may have an own copy, of a version that ships none
  const licensed = [...folders].filter(folder => existsSync(path.join(folder, LICENCE)));
  const licences = Map.groupBy(licensed, folder =>
    readFileSync(path.join(folder, LICENCE), "utf8").replaceAll("\r\n", "\n").trim()
  );
  return Array.from(
    licences,
    ([licence, holders]) => `/*! Holds ${holders.map(titleOf).toSorted().join(" and ")}:\n\n${licence}\n*/`
  ).join("\n");
}
