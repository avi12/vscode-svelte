// Writes, or with `--check` verifies, `src/vendor/pade-ide-bridge/`: the build of PADE's IDE bridge client, which is a
// git dependency of the checkout (a devDependency) that a consumer's package manager cannot install, so the tarball
// carries it. Run through `bun run gen:vendor`
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { headerOf, runGenerator } from "#generate";

const PACKAGE = "pade-ide-bridge";
const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE = path.join(ROOT, "node_modules", PACKAGE, "dist");
const TARGET = path.join(ROOT, "src", "vendor", PACKAGE);
const COMMAND = "gen:vendor";
const BUILT = /\.(?:js|d\.ts)$/u;
const TEST = /\.test\./u;

function outputs() {
  const built = readdirSync(SOURCE).filter(name => BUILT.test(name) && !TEST.test(name));
  return new Map(
    built.map(name => [
      path.join(TARGET, name),
      `${headerOf({
        command: COMMAND,
        source: `node_modules/${PACKAGE}/dist/${name}`
      })}${readFileSync(path.join(SOURCE, name), "utf8")}`
    ])
  );
}

runGenerator({
  command: "gen:vendor",
  name: "vendor",
  source: SOURCE,
  outputs
});
