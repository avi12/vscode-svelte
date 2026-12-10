// The probe extension as VS Code loads it: its types stripped into modules, since it runs from outside this package
import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";

const PROBE_FOLDER = path.resolve(import.meta.dirname, "..", "probe");
const SOURCE_EXTENSION = ".ts";

export async function installProbe(target: string) {
  await cp(PROBE_FOLDER, target, { recursive: true });
  const sources = (await readdir(target)).filter(name => name.endsWith(SOURCE_EXTENSION));
  await Promise.all(
    sources.map(async name => {
      const file = path.join(target, name);
      const stripped = stripTypeScriptTypes(await readFile(file, "utf8"));
      const module = stripped.replaceAll(/(?<=from "\.\/[\w-]+)\.ts(?=")/gu, ".mjs");
      await writeFile(file.replace(/\.ts$/u, ".mjs"), module);
      await rm(file);
    })
  );
}
