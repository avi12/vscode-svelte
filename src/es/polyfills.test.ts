import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import browserData from "@mdn/browser-compat-data" with { type: "json" };

import { bundled } from "#testing/es/bundle.ts";
import { descriptorOf, removeNatives } from "#testing/es/natives.ts";

import { installerOf } from "./catalog.ts";
import { IMPORTED_GLOBALS, POLYFILLS, Realm, UNAVAILABLE } from "./polyfills.ts";

/** How many parameters the specification gives each function. */
const LENGTHS: Readonly<Record<string, number>> = {
  "Map.prototype.getOrInsert": 2,
  "Map.prototype.getOrInsertComputed": 2,
  "WeakMap.prototype.getOrInsert": 2,
  "WeakMap.prototype.getOrInsertComputed": 2,
  "Iterator.concat": 0,
  "Iterator.zip": 1,
  "Iterator.zipKeyed": 1,
  "Iterator.prototype.join": 1,
  "Iterator.prototype.includes": 1,
  "Iterator.prototype.chunks": 1,
  "Iterator.prototype.windows": 1,
  "Math.sumPrecise": 1,
  "Math.f16round": 1,
  "DataView.prototype.getFloat16": 1,
  "DataView.prototype.setFloat16": 2,
  "Uint8Array.fromBase64": 1,
  "Uint8Array.prototype.setFromBase64": 1,
  "Uint8Array.prototype.toBase64": 0,
  "Uint8Array.fromHex": 1,
  "Uint8Array.prototype.setFromHex": 1,
  "Uint8Array.prototype.toHex": 0,
  "RegExp.escape": 1,
  "Promise.try": 1,
  "Error.isError": 1,
  "Atomics.pause": 0,
  "Iterator.prototype[Symbol.dispose]": 0,
  "AsyncIterator.prototype[Symbol.asyncDispose]": 0,
  SuppressedError: 3,
  DisposableStack: 0,
  AsyncDisposableStack: 0,
  "Date.prototype.toTemporalInstant": 0
};
/** A size is given for reading, so it may be off by this share. */
const SIZE_TOLERANCE = 0.1;

const installed = POLYFILLS.filter(({ realm }) => realm !== Realm.PAGE);
/** `Symbol.dispose` cannot be taken from an engine that has it. */
const removable = installed.flatMap(({ names }) => names).filter(name => !name.startsWith("Symbol."));

async function installAll() {
  for (const { module } of installed) {
    const { install } = await import(pathToFileURL(module).href);
    install();
  }
}

/** The first Chrome with the name, by MDN's data; `undefined` if no release has it. */
function chromeOf(name: string) {
  // MDN has no level for a prototype, and `@@` before the name of a symbol that is a key
  const path = name
    .replace(".prototype", "")
    .replace(/\[Symbol\.(\w+)\]$/u, ".@@$1")
    .split(".");
  let level: unknown = browserData.javascript["builtins"];
  for (const step of path) {
    level = Object.getOwnPropertyDescriptor(Object(level), step)?.value;
  }
  const [release] = [Object(level).__compat?.support.chrome ?? []].flat();
  return release?.flags === undefined ? Number(release?.version_added) || undefined : undefined;
}

test("each polyfill adds its members as the specification describes them", async () => {
  removeNatives(removable);
  await installAll();

  for (const name of removable) {
    const { value, ...flags } = descriptorOf(name) ?? {};
    assert.deepEqual(
      {
        ...flags,
        length: value?.length
      },
      {
        writable: true,
        enumerable: false,
        configurable: true,
        length: LENGTHS[name]
      },
      name
    );
    const key = /\[.*\]$/u.exec(name)?.[0] ?? name.split(".").pop();
    assert.equal(value.name, key);
  }
});

test("what the engine has is never replaced", async () => {
  const before = removable.map(name => descriptorOf(name)?.value);
  await installAll();
  assert.deepEqual(
    removable.filter((name, i) => descriptorOf(name)?.value !== before[i]),
    []
  );
});

for (const { names, chrome } of [...POLYFILLS, ...IMPORTED_GLOBALS, ...UNAVAILABLE]) {
  test(`Chrome ${chrome ?? "without a version"} is the first with ${names.join(", ")}`, () => {
    const versions = names.map(chromeOf);
    const isComplete = versions.every(version => version !== undefined);
    assert.equal(isComplete ? Math.max(...versions) : undefined, chrome);
  });
}

async function assertSize({ source, size }: { source: string; size: number }) {
  const code = await bundled({ source });
  const difference = Math.abs(code.length - size) / size;
  assert.ok(difference < SIZE_TOLERANCE, `${code.length} bytes, not ${size}`);
}

for (const polyfill of POLYFILLS) {
  test(`${polyfill.names[0]} is of the size that the catalog says`, () =>
    assertSize({
      source: installerOf([polyfill]),
      size: polyfill.size
    }));
}

for (const { name, module, size } of IMPORTED_GLOBALS) {
  test(`${name} by import is of the size that the catalog says`, () =>
    assertSize({
      source: `import { ${name} } from ${JSON.stringify(module)}; console.log(${name});`,
      size
    }));
}
