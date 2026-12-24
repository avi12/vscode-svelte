import assert from "node:assert/strict";
import { test } from "node:test";
import { queryObjects, setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import {
  FUNCTION_EPILOGUE,
  FUNCTION_PROLOGUE,
  functionEvaluator
} from "#runtime/native/modules/evaluator/function-evaluator.ts";

const MODULE_ID = "/panel.ts";

setFlagsFromString("--expose-gc");
const collectGarbage: () => void = runInNewContext("gc");

/** What the server puts first in a class, and after it. */
const INSTANCE_KEY = 'Symbol.for("vscode-svelte.instance")';
const FIELDS_KEY = 'Symbol.for("vscode-svelte.fields")';
/** More than the tracker follows of one class. */
const TOO_MANY = 20_000;

/** How many `WeakRef`s there are, after a collection. */
function countReferences() {
  return Number(queryObjects(WeakRef));
}

/** A class as the server writes it: `fields` are its public ones, by name, and `members` whatever else it has. */
function classOf({
  name = "Panel",
  base,
  fields = {},
  members = ""
}: {
  name?: string;
  base?: string;
  fields?: Record<string, string> | undefined;
  members?: string;
}) {
  const fills = Object.entries(fields).map(
    ([key, value]) => `if(!("${key}" in made)){made["${key}"]=(function(){return (${value});}).call(made);}`
  );
  const declared = Object.entries(fields).map(([key, value]) => `${key} = ${value};`);
  return `class ${name}${base === undefined ? "" : ` extends ${base}`} {[${INSTANCE_KEY}]=typeof __vite_ssr_track__==="function"?__vite_ssr_track__(this,"${name}",${members.includes("#")}):undefined;static [${FIELDS_KEY}](made){${fills.join("")}}
${declared.join("\n")}
${members}
};typeof __vite_ssr_class__==="function"&&__vite_ssr_class__("${name}", ${name});
__vite_ssr_exportName__("${name}", () => ${name});
`;
}

/** A class that says which version of it an instance is of. */
function versioned({ version, ...parts }: Parameters<typeof classOf>[0] & { version: string }) {
  return classOf({
    ...parts,
    members: `version() { return "${version}"; }${parts.members ?? ""}`
  });
}

interface Instance {
  version(): string;
  size?: unknown;
  filled?: unknown;
}

/** One module, whose versions the evaluator runs. */
function moduleOf() {
  const reports: unknown[] = [];
  let code = "";
  let count = 0;
  function version() {
    return {
      id: MODULE_ID,
      url: `file://${MODULE_ID}?v=${count}`,
      file: MODULE_ID
    };
  }
  const evaluator = functionEvaluator({
    isProject: () => true,
    versionOf: async () => version(),
    takeSource: () => FUNCTION_PROLOGUE + code + FUNCTION_EPILOGUE,
    onMigrated: ({ name, migrated, kept }) => reports.push([name, migrated, kept])
  });
  /** Runs the next version, whose swap goes on. */
  async function run(next: string) {
    code = next;
    count += 1;
    const isApplied = await evaluator.importModule(MODULE_ID).then(
      () => true,
      () => false
    );
    evaluator.loaded({
      version: version(),
      isApplied
    });
  }

  return {
    run,
    settle: evaluator.settle,
    /** Runs the next version, and ends the swap; what became of the live instances. */
    async swap(next: string) {
      await run(next);
      evaluator.settle();
      return reports.splice(0);
    },
    /** An instance of a class of the version that runs. */
    async make(name = "Panel") {
      const made = (await evaluator.importModule(MODULE_ID))[name];
      assert.ok(made instanceof Function);
      const constructible = Object(made);
      const instance: Instance = new constructible();
      return instance;
    },
    async isOf({ instance, name = "Panel" }: { instance: object; name?: string }) {
      const type = (await evaluator.importModule(MODULE_ID))[name];
      return type instanceof Function && instance instanceof type;
    }
  };
}

test("a live instance moves to each new version, and gets the fields it lacks", async () => {
  const { swap, make, isOf } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = await make();
  for (const version of ["two", "three", "four"]) {
    const reports = await swap(
      versioned({
        version,
        fields: {
          filled: `"${version}"`
        }
      })
    );
    assert.deepEqual(reports, [["Panel", 1, 0]]);
    assert.equal(instance.version(), version);
    assert.ok(await isOf({ instance }));
    // What it already held stays: only what it lacks is filled in
    assert.equal(instance.filled, "two");
  }
});

test("until the swap is over, an instance is what it was made as: its generation is disposed by its own code", async () => {
  const { run, settle, make, swap } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = await make();
  await run(
    versioned({
      version: "two",
      fields: {
        size: "10"
      }
    })
  );
  const ofNext = await make();
  assert.equal(instance.version(), "one");
  assert.ok(!("size" in instance));
  settle(new Set([MODULE_ID]));
  assert.equal(instance.version(), "one", "something still runs the version before");

  // The versions that were held back go over together
  await run(versioned({ version: "three" }));
  settle();
  assert.deepEqual([instance.version(), ofNext.version()], ["three", "three"]);
});

test("instances of a subclass keep its own methods as the class it extends changes, three times over", async () => {
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const first = Object(Object(await make()).constructor);
  const wide = class extends first {
    own() {
      return `own of ${this["version"]()}`;
    }
  };
  const instances = [new wide(), new wide()];
  for (const version of ["two", "three", "four"]) {
    assert.deepEqual(
      await swap(
        versioned({
          version,
          members: `static made = "${version}";`
        })
      ),
      [["Panel", 2, 0]]
    );
    for (const instance of instances) {
      assert.equal(Object(instance).own(), `own of ${version}`);
      assert.ok(instance instanceof wide);
    }
    assert.equal(Object(wide).made, version);
  }
  assert.equal(Object(new wide()).own(), "own of four");
});

test("a frozen instance stays with its version, and does not stop the swap", async () => {
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = Object.freeze(await make());
  assert.deepEqual(await swap(versioned({ version: "two" })), [["Panel", 0, 1]]);
  assert.equal(instance.version(), "one");
  // It is told of once, at the swap that left it behind
  assert.deepEqual(await swap(versioned({ version: "three" })), []);
});

test("an instance that holds #private members stays, also as one of a subclass that has none", async () => {
  const { swap, make } = moduleOf();
  function source(version: string) {
    const wide = classOf({
      name: "Wide",
      base: "Panel"
    });
    return (
      versioned({
        version,
        members: "#count = 1; count() { return this.#count; }"
      }) + wide
    );
  }

  await swap(source("one"));
  const instances = [await make(), await make("Wide")];
  assert.deepEqual(await swap(source("two")), [
    ["Panel", 0, 2],
    ["Wide", 0, 1]
  ]);
  for (const instance of instances) {
    assert.deepEqual([instance.version(), Object(instance).count()], ["one", 1]);
  }
});

test("an instance never moves to a class whose #private members it lacks, nor to one that extends such a class", async () => {
  const { swap, make } = moduleOf();
  const wide = classOf({
    name: "Wide",
    base: "Panel"
  });
  await swap(versioned({ version: "one" }) + wide);
  const instances = [await make(), await make("Wide")];
  await swap(
    versioned({
      version: "two",
      members: "#count = 1; count() { return this.#count; }"
    }) + wide
  );
  assert.deepEqual(
    instances.map(instance => instance.version()),
    ["one", "one"]
  );
});

test("a field whose initializer throws does not stop the swap", async context => {
  const reported = context.mock.method(console, "error", () => {});
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = await make();
  const reports = await swap(
    versioned({
      version: "two",
      fields: {
        size: "missing.size"
      }
    })
  );
  assert.deepEqual(reports, [["Panel", 1, 0]]);
  assert.equal(instance.version(), "two");
  assert.equal(instance.size, undefined);
  assert.equal(reported.mock.callCount(), 1);
});

test("a field's initializer runs once it is read, so an instance that was disposed opens nothing again", async () => {
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instances = [await make(), await make(), await make()];
  const [reading, writing, disposed] = instances;
  assert.ok(reading && writing && disposed);
  const sizes = `static opened = 0;`;
  for (const version of ["two", "three"]) {
    await swap(
      versioned({
        version,
        members: sizes,
        fields: {
          size: `"${version}" + ++Panel.opened`
        }
      })
    );
  }
  assert.equal(reading.size, "three1", "the newest version's");
  assert.equal(reading.size, "three1");
  writing.size = "own";
  assert.equal(writing.size, "own");
  assert.deepEqual(Object.keys(disposed), Object.keys(reading));
  assert.equal(Object(Object(disposed).constructor).opened, 1);
});

test("an instance of a subclass gets the fields that either class adds", async () => {
  const { swap, make } = moduleOf();
  function source(fields?: Record<string, string>[]) {
    return (
      versioned({
        version: "one",
        fields: fields?.[0]
      }) +
      classOf({
        name: "Wide",
        base: "Panel",
        fields: fields?.[1]
      })
    );
  }
  await swap(source());
  const instance = await make("Wide");
  await swap(source([{ size: "1" }, { filled: "this.size + 1" }]));
  assert.deepEqual([instance.filled, instance.size], [2, 1]);
});

test("a version that did not run through leaves no trace on the instances, and the next one moves them", async () => {
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = await make();
  await swap(
    `${versioned({
      version: "broken",
      fields: {
        size: '"wrong"'
      }
    })}throw new Error("edit in progress");`
  );
  assert.equal(instance.version(), "one");
  assert.ok(!("size" in instance));
  await swap(
    versioned({
      version: "repaired",
      fields: {
        size: "10"
      }
    })
  );
  assert.deepEqual([instance.version(), instance.size], ["repaired", 10]);
});

test("instances that were collected are let go before any edit", async () => {
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const before = countReferences();
  const type = Object(Object(await make()).constructor);
  const { batches, size } = {
    batches: 20,
    size: 2000
  };
  for (let batch = 0; batch < batches; batch++) {
    for (let index = 0; index < size; index++) {
      Object(new type());
    }

    // A reference holds what it is of until the job ends
    await new Promise(resolve => setImmediate(resolve));
    collectGarbage();
  }
  const kept = countReferences() - before;
  assert.ok(kept < (batches * size) / 10, `${kept} references of ${batches * size} dead instances`);
});

test("a class with too many live instances is followed no more, which is told once, when an edit misses them", async context => {
  const told = context.mock.method(console, "warn", () => {});
  const { swap, make } = moduleOf();
  await swap(versioned({ version: "one" }));
  const instance = await make();
  const type = Object(Object(instance).constructor);
  const before = countReferences();
  const live = Array.from({ length: TOO_MANY }, () => new type());
  assert.ok(countReferences() <= before);
  assert.equal(told.mock.callCount(), 0);
  await swap(versioned({ version: "two" }));
  await swap(versioned({ version: "three" }));
  assert.equal(instance.version(), "one");
  assert.equal(Object(live[0]).version(), "one");
  assert.match(String(told.mock.calls[0]?.arguments[0]), /^The class Panel had more than/u);
  assert.equal(told.mock.callCount(), 1);
});
