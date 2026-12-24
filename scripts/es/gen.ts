// Writes, or with `--check` verifies, the polyfills of `src/es` as text for the runtime of `dev`: it has no packages and
// no bundler, and a page is given its scripts as text. Run through `bun run gen:es`
import { readFileSync } from "node:fs";
import path from "node:path";

import { scriptOf } from "#commands/build/polyfills/bundle.ts";
import { TEMPORAL_CHROME } from "#es/polyfills.ts";
import { headerOf, runGenerator } from "#generate";
import { enginesFor } from "#shared/engines/oldest-engines.ts";
import { targetsFor } from "#shared/engines/targets.ts";

const COMMAND = "gen:es";
const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE = path.join(ROOT, "src", "es");
const TARGET = path.join(ROOT, "src", "runtime", "native", "polyfills", "scripts.generated.ts");
/** The packages whose code is in the file. */
const PACKAGES = ["temporal-polyfill", "@petamoriken/float16"];
/** What runs a web extension host too, so no bundler rewrites the scripts once more. */
const { web: target } = targetsFor(
  enginesFor({
    range: "*",
    isLocalOnly: false
  })
);

function moduleOf(file: string) {
  return JSON.stringify(path.join(SOURCE, file));
}

/** Each script: what it is, and the module it is made of. */
const SCRIPTS = {
  SMALL_POLYFILLS: {
    about: "Adds every small API that the engine lacks, as `vscode-svelte/es` does",
    source: `import ${moduleOf("es.ts")};`
  },
  TEMPORAL: {
    about:
      "An expression of what has `Temporal`, what adds `Date.prototype.toTemporalInstant` and what adds both to a page",
    source: [
      `export { Temporal } from ${moduleOf("temporal/value.ts")};`,
      `export { install as installInstant } from ${moduleOf("temporal/date.ts")};`,
      'export { install as installInPage } from "temporal-polyfill/full/shim";'
    ].join("\n")
  },
  FLOAT16_ARRAY: {
    about: "An expression of what has `Float16Array`",
    source: `export { Float16Array } from ${moduleOf("numbers/float16-array.ts")};`
  }
};

/** The licence of a package, which goes wherever its code does. */
function licenceOf(name: string) {
  const folder = path.join(ROOT, "node_modules", name);
  const { version } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8"));
  const text = readFileSync(path.join(folder, "LICENSE"), "utf8").trim();
  return [`Holds ${name} ${version}:`, "", ...text.split(/\r?\n/u)].map(line => `// ${line}`.trimEnd()).join("\n");
}

/** A string literal, in single quotes as the formatter has it for what holds more double ones. */
function literalOf(text: string) {
  const escaped = JSON.stringify(text).slice(1, -1);
  return `'${escaped.replaceAll('\\"', '"').replaceAll("'", String.raw`\'`)}'`;
}

async function outputs() {
  const scripts = await Promise.all(
    Object.entries(SCRIPTS).map(async ([name, { about, source }]) => {
      const script = await scriptOf({
        source,
        target
      });
      return `/** ${about}. */\nexport const ${name} =\n  ${literalOf(script)};\n`;
    })
  );
  const header = headerOf({
    command: COMMAND,
    source: "src/es/"
  });
  const chrome = `/** The first Chrome whose V8 has \`Temporal\`. */\nexport const TEMPORAL_CHROME = ${TEMPORAL_CHROME};\n`;
  return new Map([[TARGET, [header + PACKAGES.map(licenceOf).join("\n//\n"), "", chrome, ...scripts].join("\n")]]);
}

const written = await outputs();
runGenerator({
  command: "gen:es",
  name: "es",
  source: SOURCE,
  outputs: () => written
});
