import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import { bundled } from "#testing/es/bundle.ts";
import { EVERY_API } from "#testing/es/every-api.ts";
import { descriptorOf, removeNatives } from "#testing/es/natives.ts";

import {
  ANY_ENGINE,
  importedGlobalsFor,
  importedGlobalsIn,
  installerOf,
  namesIn,
  polyfillsFor,
  Realm,
  unavailableIn
} from "./catalog.ts";
import { IMPORTED_GLOBALS, POLYFILLS } from "./polyfills.ts";

/** The V8 of a page in VS Code 1.105. */
const OLDEST_PAGE = 138;
/** The V8 of its remote extension host, a plain Node. */
const OLDEST_REMOTE = 124;
const DAY_OF_YEAR = 358;

/** How code uses each polyfill: what the catalog must find, by the first name of the row, and what it comes to. */
const USES = [
  {
    needs: ["Map.prototype.getOrInsert"],
    source: "const map = new Map(); map.getOrInsert('a', []).push(1); answer([map.getOrInsertComputed('a', String)]);",
    expected: [[1]]
  },
  {
    needs: ["Iterator.concat"],
    source: "answer([...Iterator.concat([1], new Set([2]))]);",
    expected: [1, 2]
  },
  {
    needs: ["Iterator.zip"],
    source: "answer([...Iterator.zip([[1, 2], ['a', 'b']]), ...Iterator.zipKeyed({ one: [1] })]);",
    expected: [[1, "a"], [2, "b"], { one: 1 }]
  },
  {
    needs: ["Iterator.prototype.join"],
    source: "answer(new Set([1, 2]).values().map(value => value * 2).join('-'));",
    expected: "2-4"
  },
  {
    needs: ["Iterator.prototype.includes"],
    source: "function* count() { yield 1; yield 2; } answer(count().includes(2));",
    expected: true
  },
  {
    needs: ["Iterator.prototype.chunks"],
    source: "answer([[1, 2, 3].values().chunks(2).toArray(), [1, 2, 3].values().windows(2).toArray()]);",
    expected: [
      [[1, 2], [3]],
      [
        [1, 2],
        [2, 3]
      ]
    ]
  },
  {
    needs: ["Math.sumPrecise"],
    source: "answer(Math.sumPrecise([1e20, 0.1, -1e20]));",
    expected: 0.1
  },
  {
    needs: ["Math.f16round"],
    source:
      "const view = new DataView(new ArrayBuffer(2)); view.setFloat16(0, 1.1); answer(view.getFloat16(0) === Math.f16round(1.1));",
    expected: true
  },
  {
    needs: ["Uint8Array.fromBase64"],
    source: "answer(Uint8Array.fromBase64('AQID').toBase64({ omitPadding: true }));",
    expected: "AQID"
  },
  {
    needs: ["Uint8Array.fromHex"],
    source: "answer([...Uint8Array.fromHex('0aff')]);",
    expected: [10, 255]
  },
  {
    needs: ["RegExp.escape"],
    source: "answer(RegExp.escape('a.b'));",
    expected: String.raw`\x61\.b`
  },
  {
    needs: ["RegExp.escape"],
    source: "const { escape } = RegExp; answer(typeof escape);",
    expected: "function"
  },
  {
    needs: ["Promise.try"],
    source: "answer(Promise.try(() => 1) instanceof Promise);",
    expected: true
  },
  {
    needs: ["Error.isError"],
    source: "answer([Error.isError(new TypeError()), Error.isError({ message: '' })]);",
    expected: [true, false]
  },
  {
    needs: ["Atomics.pause"],
    source: "answer(Atomics.pause() === undefined);",
    expected: true
  },
  {
    needs: ["Symbol.dispose"],
    source: "answer(typeof { [Symbol.dispose]() {} }[Symbol.dispose]);",
    expected: "function"
  },
  {
    needs: ["Symbol.dispose"],
    source: "const Names = Symbol; answer(typeof Names.dispose);",
    expected: "symbol"
  },
  {
    needs: ["Symbol.dispose", "Iterator.prototype[Symbol.dispose]"],
    source: "function* one() { yield 1; } answer(typeof one()[Symbol.dispose]);",
    expected: "function"
  },
  {
    needs: ["Iterator.prototype[Symbol.dispose]", "DisposableStack"],
    source:
      "function* one() { yield 1; } const stack = new DisposableStack(); const it = stack.use(one()); stack.dispose(); answer(it.next().done);",
    expected: true
  },
  {
    needs: ["Symbol.dispose", "AsyncIterator.prototype[Symbol.asyncDispose]"],
    source: "async function* one() { yield 1; } answer(typeof one()[Symbol.asyncDispose]);",
    expected: "function"
  },
  {
    needs: ["SuppressedError"],
    source: "answer(new SuppressedError(1, 2, 'both').message);",
    expected: "both"
  },
  {
    needs: ["DisposableStack"],
    source: "const stack = new DisposableStack(); stack.defer(() => answer('disposed')); stack.dispose();",
    expected: "disposed"
  },
  {
    needs: ["AsyncDisposableStack"],
    source: "answer(new AsyncDisposableStack().disposed);",
    expected: false
  }
];

/** What code answers in a realm without any of the APIs. */
function answerWithoutNatives(code: string) {
  const missing = POLYFILLS.flatMap(({ names }) => names).filter(name => !/^(?:Async\w+\.|Symbol)/u.test(name));
  const context = createContext({});
  const isDeleted = [...missing, "Float16Array"].map(name => `delete globalThis.${name}`).join(" && ");
  assert.ok(runInContext(isDeleted, context));
  runInContext(`globalThis.answer = value => { globalThis.answered = JSON.stringify(value); };\n${code}`, context);
  return JSON.parse(context["answered"]);
}

for (const { needs, source, expected } of USES) {
  test(`a bundle with ${source} gets ${needs.join(", ")} and runs`, async () => {
    const polyfills = polyfillsFor({
      code: await bundled({ source }),
      engine: ANY_ENGINE,
      realm: Realm.HOST
    });
    assert.deepEqual(
      polyfills.map(({ names }) => names[0]),
      needs
    );

    const code = await bundled({ source: `${installerOf(polyfills)}\n${source}` });
    assert.deepEqual(answerWithoutNatives(code), expected);
  });
}

test("the code that the other tests run names every API of the catalog", () => {
  const names = [...POLYFILLS, ...IMPORTED_GLOBALS].flatMap(standIn => standIn.names);
  assert.deepEqual(
    names.filter(name => !EVERY_API.includes(name.split(/\W+/u).findLast(Boolean) ?? "")),
    []
  );
});

test("an engine that has an API gets no polyfill for it", () => {
  const { chrome = 0 } = POLYFILLS.find(({ names }) => names.includes("Iterator.concat")) ?? {};
  const code = "Iterator.concat()";
  function countFor(engine: number) {
    return polyfillsFor({
      code,
      engine,
      realm: Realm.PAGE
    }).length;
  }

  assert.deepEqual([countFor(chrome - 1), countFor(chrome)], [1, 0]);
});

test("ordinary code gets no polyfill", async () => {
  const source = `
    class Panel { dispose() { this.items.forEach(item => item.dispose()); } }
    const tags = { [Symbol.iterator]: null, [Symbol.toStringTag]: 'Panel' };
    if (typeof Symbol !== 'undefined' && text instanceof RegExp) { try { show(new RegExp(escape(text)), tags); } catch {} }
    show(new Panel(), ["a"].concat(["b"]).join(), text.includes("a"), Promise.all([]), video.pause(), chunk);
    for (const [key, value] of new Map().entries()) { show(key, value); }`;
  assert.deepEqual(
    polyfillsFor({
      code: await bundled({ source }),
      engine: ANY_ENGINE,
      realm: Realm.HOST
    }),
    []
  );
});

test("the asynchronous iterators of Node's modules are disposable, and none is where there are none", () => {
  const disposal = "await using changes = watch('.'); show(Symbol.asyncDispose);";
  for (const [ahead, isDue] of [
    ['const { watch } = require("node:fs/promises");', true],
    ["const { watch } = require(`events`);", true],
    ['const { watch } = require("./files.cjs");', false]
  ] as const) {
    const found = polyfillsFor({
      code: ahead + disposal,
      engine: OLDEST_REMOTE,
      realm: Realm.HOST,
      isNode: true
    });
    assert.equal(
      found.some(({ names }) => names.includes("AsyncIterator.prototype[Symbol.asyncDispose]")),
      isDue,
      ahead
    );
  }
});

test("an iterator of one chunk is joined in another", () => {
  const code = ["export function* rows() { yield 1; }", "show(rows().join());"];
  const [join] = polyfillsFor({
    code,
    engine: OLDEST_PAGE,
    realm: Realm.PAGE
  });
  assert.deepEqual(join?.names, ["Iterator.prototype.join"]);
});

test("a host takes Temporal and Float16Array by import and leaves its globals alone", async () => {
  const source = `answer([Temporal.PlainDate.from("2026-12-24").dayOfYear, new Float16Array([1.1])[0] === 1.099609375,
    typeof globalThis.Temporal, typeof globalThis.Float16Array]);`;
  const code = await bundled({
    source,
    globals: importedGlobalsFor({
      engine: OLDEST_REMOTE,
      realm: Realm.HOST
    })
  });
  assert.deepEqual(answerWithoutNatives(code), [DAY_OF_YEAR, true, "undefined", "undefined"]);
});

test("a host's date becomes an instant", async () => {
  const source = "answer(new Date(0).toTemporalInstant().epochMilliseconds);";
  const polyfills = polyfillsFor({
    code: source,
    engine: OLDEST_REMOTE,
    realm: Realm.HOST
  });
  assert.equal(answerWithoutNatives(await bundled({ source: `${installerOf(polyfills)}\n${source}` })), 0);
});

test("a page gets Temporal as a global before its code runs", async () => {
  const source = "globalThis.answered = new Intl.DateTimeFormat('en').format(Temporal.PlainDate.from('2026-12-24'));";
  const target = {
    engine: OLDEST_PAGE,
    realm: Realm.PAGE
  };
  assert.deepEqual(
    importedGlobalsFor(target).map(({ name }) => name),
    []
  );

  const code = await bundled({
    source: `${installerOf(
      polyfillsFor({
        code: source,
        ...target
      })
    )}\n${source}`
  });
  removeNatives(["Temporal", "Date.prototype.toTemporalInstant"]);
  await import(`data:text/javascript,${encodeURIComponent(code)}`);
  assert.equal(descriptorOf("answered")?.value, "12/24/2026");
});

test("what no polyfill brings is found by the name that the code calls it by", () => {
  function namesFor(code: string) {
    return unavailableIn({
      code,
      engine: OLDEST_REMOTE
    }).flatMap(({ names }) =>
      namesIn({
        names,
        code
      })
    );
  }

  assert.deepEqual(namesFor("new Intl.DurationFormat(`en`)"), ["Intl.DurationFormat"]);
  assert.deepEqual(namesFor("new Intl.Locale(`en`).getWeekInfo()"), ["Intl.Locale.prototype.getWeekInfo"]);
  assert.deepEqual(namesFor("calendar.getWeekInfo()"), []);
});

test("a global that is taken by import counts where the code names it, not where a text does", () => {
  function namesFor(code: string) {
    return importedGlobalsIn({
      code,
      engine: OLDEST_REMOTE,
      realm: Realm.HOST
    }).map(({ name }) => name);
  }

  assert.deepEqual(namesFor("Temporal.Now.instant()"), ["Temporal"]);
  assert.deepEqual(namesFor("mine.Temporal.Now;`Temporal`"), []);
});
