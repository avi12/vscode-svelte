// Edits of host modules, through the loader and the real server: what an edit in progress leaves running, and what of
// the running version goes over to the next one
import { after, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { setUpProject, until } from "./project.ts";
import type { Files } from "./project.ts";

const SEEN_GLOBAL = "hostEditsSeen";

/** Ends a case's module: `activate` keeps the first version's `made`, and `look` is asked for what it shows. */
function activating({ made = "undefined", look }: { made?: string; look: string }) {
  return `
export function activate(kept) {
  kept.made ??= ${made};
  kept.look = () => ${look};
}
`;
}

function panel({ version, look, last = "" }: { version: string; look: string; last?: string }) {
  return `class Panel {
  version() { return ${JSON.stringify(version)}; }
}
class Wide extends Panel {
  own() { return "own of " + this.version(); }
}
const frozen = () => Object.freeze(new Panel());
${last}
${activating({
  made: "[new Panel(), new Wide(), frozen(), Wide]",
  look
})}`;
}

/** Whose instances each made is, and by which version's methods they answer. */
const PANEL_LOOK = `[
  kept.made[0].version(), kept.made[0] instanceof Panel,
  kept.made[1].own(), kept.made[1] instanceof Wide, kept.made[1] instanceof Panel,
  kept.made[2].version()
]`;

interface Step {
  files: Files;
  /** What the module shows then. */
  seen?: unknown;
  /** What the output says then. */
  said?: RegExp;
}

interface Case {
  title: string;
  /** The files of the module's folder, at first and as each edit writes them. */
  steps: Step[];
}
const CASES: Record<string, Case> = {
  missing: {
    title: "an import of a name that comes with the next save keeps the running version, then runs",
    steps: [
      {
        files: {
          "names.ts": "export const one = 1;",
          "main.ts": `import { one } from "./names.ts";${activating({ look: "one" })}`
        },
        seen: 1
      },
      {
        files: {
          "main.ts": `import { one, two } from "./names.ts";${activating({ look: "one + two" })}`
        },
        said: /missing.main\.ts imports "two" of \S+missing\/names\.ts, which does not export it/u,
        seen: 1
      },
      {
        files: {
          "names.ts": "export const one = 1;\nexport const two = 10;"
        },
        seen: 11
      }
    ]
  },
  first: {
    title: "a module that fails at first for want of a name starts once the name is there",
    steps: [
      {
        files: {
          "names.ts": "export const one = 1;",
          "main.ts": `import { two } from "./names.ts";${activating({ look: "two" })}`
        },
        said: /first.main\.ts imports "two" of/u
      },
      {
        files: {
          "names.ts": "export const two = 2;"
        },
        seen: 2
      }
    ]
  },
  classes: {
    title: "live instances go with each version, a subclass's too, and with none that did not run through",
    steps: [
      {
        files: {
          "main.ts": panel({
            version: "one",
            look: PANEL_LOOK
          })
        },
        seen: ["one", true, "own of one", true, true, "one"]
      },
      {
        files: {
          "main.ts": panel({
            version: "two",
            look: PANEL_LOOK
          })
        },
        seen: ["two", true, "own of two", true, true, "one"]
      },
      {
        files: {
          "main.ts": panel({
            version: "broken",
            look: PANEL_LOOK,
            last: `throw new Error("edit in progress");`
          })
        },
        said: /Error: edit in progress/u,
        seen: ["two", true, "own of two", true, true, "one"]
      },
      {
        files: {
          "main.ts": panel({
            version: "three",
            look: PANEL_LOOK
          })
        },
        seen: ["three", true, "own of three", true, true, "one"]
      }
    ]
  },
  inherited: {
    title: "an instance of a subclass in another module gets the fields that its base class gains",
    steps: [
      {
        files: {
          "base.ts": `export class Base { size() { return 0; } }`,
          "main.ts": `import { Base } from "./base.ts";
class Wide extends Base { own = "own"; }
${activating({
  made: "new Wide()",
  look: "[kept.made.own, kept.made.size()]"
})}`
        },
        seen: ["own", 0]
      },
      {
        files: {
          "base.ts": `export class Base { items = [1, 2]; size() { return this.items.length; } }`
        },
        seen: ["own", 2]
      }
    ]
  },
  cycle: {
    title: "modules that export all of each other, and import what the other gets later, run",
    steps: [
      {
        files: {
          "a.ts": `import { C } from "./other.ts";\nexport const A1 = "a" + C;`,
          "b.ts": `import { A1, C } from "./other.ts";\nexport const B1 = A1 + C;`,
          "index.ts": `export * from "./a.ts";\nexport * from "./b.ts";`,
          "other.ts": `export * from "./index.ts";\nexport const C = 1;`,
          "main.ts": `import { B1 } from "./index.ts";${activating({ look: "B1" })}`
        },
        seen: "a11"
      }
    ]
  },
  disposed: {
    title: "an instance that is disposed as its generation stops is still what that generation made",
    steps: ["save", "change"].map(event => ({
      files: {
        "main.ts": `class Watcher {
  ${event === "save" ? "" : "#count = 1;"}
  listener = () => {};
  constructor(readonly bus) { bus.on("${event}", this.listener); }
  dispose() { this.bus.off("${event}", this.listener)${event === "save" ? "" : ".setMaxListeners(this.#count)"}; }
}
export async function activate(kept, context) {
  const { EventEmitter } = await import("node:events");
  const bus = (kept.bus ??= new EventEmitter());
  context.subscriptions.push(new Watcher(bus));
  kept.look = () => [bus.listenerCount("save"), bus.listenerCount("change")];
}`
      },
      seen: event === "save" ? [1, 0] : [0, 1]
    }))
  },
  requested: {
    title: "what only a request imports turns over once it runs, and not when it fails",
    steps: [
      ["one", ""],
      ["two", "missing();"],
      ["three", ""]
    ].map(([version, last]) => ({
      files: {
        "panel.ts": `export const read = () => describe();
function describe() { return "${version}"; }
export class Panel { text() { return "${version}/" + describe(); } }
${last}`,
        "main.ts": `export function activate(kept) {
  kept.failures ??= 0;
  kept.look = () => [kept.made?.text(), kept.read?.(), kept.failures];
  import("./panel.ts").then(({ Panel, read }) => {
    kept.made ??= new Panel();
    kept.read ??= read;
  }, () => { kept.failures += 1; });
}`
      },
      seen: version === "three" ? ["three/three", "three", 1] : ["one/one", "one", version === "one" ? 0 : 1]
    }))
  },
  json: {
    title: "a JSON module that does not parse keeps the running version, and its file is named",
    steps: [
      {
        files: {
          "data.json": `{ "a": 1 }`,
          "main.ts": `import data from "./data.json";
${activating({ look: "data.a" })}`
        },
        seen: 1
      },
      {
        files: {
          "data.json": `{ "a": 1`
        },
        said: /json\/data\.json: Expected/u,
        seen: 1
      }
    ]
  },
  commonjs: {
    title: "an edit of a CommonJS file swaps",
    steps: [1, 2].map(version => ({
      files: {
        "legacy.cjs": `exports.version = ${version};`,
        "main.ts": `import { version } from "./legacy.cjs";
${activating({ look: "version" })}`
      },
      seen: version
    }))
  },
  computed: {
    title: "what a computed import() reached swaps, by any attribute",
    steps: [
      {
        files: {
          "data.json": `{ "a": 1 }`,
          "data.txt": "one",
          "data.ts": "export const typed: string = 'one';",
          "main.ts": `const name = "data";
const { default: data } = await import(\`./\${name}.json\`, { with: { type: "json" } });
const { default: text } = await import(\`./\${name}.txt\`, { with: { type: "text" } });
const { typed } = await import(\`./\${name}.ts\`);
${activating({ look: "[data.a, text, typed]" })}`
        },
        seen: [1, "one", "one"]
      },
      {
        files: {
          "data.json": `{ "a": 2 }`
        },
        seen: [2, "one", "one"]
      },
      {
        files: {
          "data.txt": "two"
        },
        seen: [2, "two", "one"]
      },
      {
        files: {
          "data.ts": "export const typed: string = 'two';"
        },
        seen: [2, "two", "two"]
      }
    ]
  },
  failing: {
    title: "an import() that fails leaves the module it imports back, which runs, to the load that runs it",
    steps: [1, 2].map(version => ({
      files: {
        "main.ts": `export { activate } from "./panel.ts";
await new Promise(resolve => setTimeout(resolve, 100));`,
        "broken.ts": `import { Panel } from "./panel.ts";
throw new Error("no " + Panel.name);`,
        "panel.ts": `export class Panel {
  version() { return ${version}; }
}
const name = "broken";
let failure = "";
import(\`./\${name}.ts\`).catch(error => { failure = error.message; });
${activating({
  made: "new Panel()",
  look: "[kept.made.version(), kept.made instanceof Panel, failure]"
})}`
      },
      seen: [version, true, "no Panel"]
    }))
  },
  // Older engines refuse this syntax: run the file with the Node of VS Code 1.105's remote server too
  syntax: {
    title: "resources in `using` and the newest regular expressions run, swap and name their line, whatever the engine",
    steps: ["one", "two"].map(version => ({
      files: {
        "open.ts": `export const log: string[] = [];
export const open = (name: string) => ({
  name,
  [Symbol.dispose]: () => void log.push("closed " + name),
  [Symbol.asyncDispose]: async () => void log.push("closed late " + name)
});`,
        "top.ts": `import { open } from "./open.ts";
using file = open("top");
export const top = file.name;`,
        "main.ts": `import { log, open } from "./open.ts";
import { top } from "./top.ts";
class Panel {
  read() {
    using file = open(this.version());
    return file.name;
  }
  version() { return "${version}"; }
}
function names(text: string) {
  try {
    return /^(?i:a)$/.test(text) && /(?<year>\\d{4})-|-(?<year>\\d{4})/.exec("-2026")?.groups?.year === "2026";
  } catch (error) {
    // As in a build: the pattern is refused where it is used
    return error instanceof SyntaxError;
  }
}
function whereThrown() {
  using file = open("thrown");
  return new Error(file.name).stack?.match(/main\\.ts:\\d+:\\d+/)?.[0];
}
async function readLate() {
  await using file = open("late");
  return file.name;
}
const seen = [top, await readLate(), whereThrown(), names("A")];
${activating({
  made: "new Panel()",
  look: "[log.slice(0, 3).join(), ...seen, kept.made.read(), kept.made instanceof Panel]"
})}`
      },
      seen: ["closed top,closed late late,closed thrown", "top", "late", "main.ts:20:10", true, version, true]
    }))
  },
  functions: {
    title: "a call held by an older version reaches the newest function",
    steps: ["one", "two", "three"].map(version => ({
      files: {
        "main.ts": `function describe(first: string) { return "${version} " + first; }
${activating({
  made: `() => [describe("a"), describe.length, describe.name]`,
  look: "kept.made()"
})}`
      },
      seen: [`${version} a`, 1, "describe"]
    }))
  }
};

function entrypoint(name: string) {
  return `import { activate } from "../lib/${name}/main.ts";
export default {
  kind: "extension",
  activate(context) {
    return activate((globalThis.${SEEN_GLOBAL} ??= {})["${name}"] ??= {}, context);
  }
};
`;
}

/** The files as the project has them, in the folder of the case `name`. */
function placed({ name, files }: { name: string; files: Files }) {
  return Object.fromEntries(Object.entries(files).map(([file, content]) => [`lib/${name}/${file}`, content]));
}

describe("edits of host modules", () => {
  const globals: Record<string, unknown> = globalThis;
  const { write, output } = setUpProject(
    Object.assign(
      {},
      ...Object.entries(CASES).map(([name, { steps }]) => ({
        [`entrypoints/${name}.ts`]: entrypoint(name),
        ...placed({
          name,
          files: steps[0]?.files ?? {}
        })
      }))
    )
  );
  /** What the newest version that runs shows. */
  function look(name: string) {
    const show: unknown = Object(Object(globals[SEEN_GLOBAL])[name]).look;
    return show instanceof Function ? show() : undefined;
  }

  function linesSince(count: number) {
    return output().slice(count).join("\n");
  }

  after(() => {
    delete globals[SEEN_GLOBAL];
  });

  for (const [name, { title, steps }] of Object.entries(CASES)) {
    it(title, async () => {
      for (const [index, { files, seen, said }] of steps.entries()) {
        const lineCount = index === 0 ? 0 : output().length;
        const isEdit = index > 0;
        if (isEdit) {
          write(
            placed({
              name,
              files
            })
          );
        }

        await until({
          isDone: () => said === undefined || said.test(linesSince(lineCount)),
          describeWait: () => `step ${index} said:\n${linesSince(lineCount)}`
        });
        await until({
          isDone: () => isDeepStrictEqual(look(name), seen),
          describeWait: () =>
            `step ${index} shows ${JSON.stringify(look(name))}, not ${JSON.stringify(seen)}\n${linesSince(lineCount)}`
        });
      }
    });
  }
});
