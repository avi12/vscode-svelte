import assert from "node:assert/strict";
import { test } from "node:test";

import { createForwarders } from "./forwarders.ts";
import { createModuleRuns } from "./module-runs.ts";

const MODULE_ID = "/panel.ts";

/** Forwards the versions of the functions of a module, each version as the first line of a run's code does. */
function forwarding() {
  const forwarders = createForwarders();
  const runs = createModuleRuns();
  let count = 0;
  function lastRun() {
    return {
      id: MODULE_ID,
      url: String(count)
    };
  }
  return {
    settle(held: ReadonlySet<string> = new Set()) {
      runs.end({
        version: lastRun(),
        isApplied: true
      });
      for (const turned of runs.settle(held)) {
        forwarders.turnOver(turned);
      }
    },
    /** The load of the last version fails. */
    drop() {
      runs.end({
        version: lastRun(),
        isApplied: false
      });
    },
    version(latest: Parameters<typeof forwarders.forward>[0]["latest"]) {
      count += 1;
      return forwarders.forward({
        id: MODULE_ID,
        run: runs.begin(lastRun()),
        name: latest.name,
        latest
      });
    }
  };
}

/** `new made(...args)`, of a function that is no class to the types. */
function construct({ made, args = [] }: { made: unknown; args?: unknown[] }) {
  assert.ok(made instanceof Function);
  const constructible = Object(made);
  const instance: unknown = new constructible(...args);
  return instance;
}

test("a call reaches the newest version once its swap has settled, with its own `this`", () => {
  const { version, settle } = forwarding();
  const first = version(function read() {
    return ["one", this];
  });
  const receiver = {};
  assert.deepEqual(first.call(receiver), ["one", receiver]);
  settle();
  version(function read() {
    return ["two", this];
  });
  assert.deepEqual(first.call(receiver), ["one", receiver]);
  settle();
  assert.deepEqual(first.call(receiver), ["two", receiver]);
});

test("a swap that failed leaves the calls with the version that runs", () => {
  const { version, settle, drop } = forwarding();
  const first = version(function read() {
    return "one";
  });
  settle();
  version(function read() {
    return "two";
  });
  drop();
  settle();
  assert.equal(first(), "one");
});

test("a version waits while something runs the one before it, and one that failed is gone for good", () => {
  const { version, settle, drop } = forwarding();
  const first = version(function read() {
    return "one";
  });
  settle();
  version(function read() {
    return "two";
  });
  settle(new Set([MODULE_ID]));
  assert.equal(first(), "one");
  settle(new Set(["/other.ts"]));
  assert.equal(first(), "two");
  version(function read() {
    return "three";
  });
  drop();
  settle();
  assert.equal(first(), "two");
});

test("a function that the module declares no more is let go, and its callers run their own version", () => {
  const { version, settle } = forwarding();
  const first = version(function read() {
    return "one";
  });
  settle();
  version(function read() {
    return "two";
  });
  settle();
  assert.equal(first(), "two");
  version(function renamed() {
    return "three";
  });
  settle();
  assert.equal(first(), "one");
  version(function read() {
    return "four";
  });
  settle();
  assert.equal(first(), "four");
});

test("a function is a constructor: new, instanceof, new.target, prototype and its constructor", () => {
  const { version } = forwarding();
  let target: unknown;
  const panelType = version(function Panel(title) {
    target = new.target;
    Object.assign(Object(this), { title });
  });
  Object(panelType.prototype).describe = function describe() {
    return `panel ${this.title}`;
  };
  const panel = construct({
    made: panelType,
    args: ["a"]
  });
  assert.equal(Object(panel).describe(), "panel a");
  assert.ok(panel instanceof panelType);
  assert.equal(target, panelType);
  assert.equal(Object(panel).constructor, panelType);

  const wideType = class extends Object(panelType) {
    isWide = true;
  };
  const wide = construct({
    made: wideType,
    args: ["b"]
  });
  assert.equal(Object(wide).describe(), "panel b");
  assert.equal(Object(wide).isWide, true);
  assert.ok(wide instanceof panelType);
  assert.equal(target, wideType);
});

test("a prototype that is replaced is the one instances get", () => {
  const { version } = forwarding();
  const panelType = version(function Panel() {});
  panelType.prototype = {
    describe: () => "replaced"
  };
  const panel = construct({ made: panelType });
  assert.equal(Object(panel).describe(), "replaced");
  assert.ok(panel instanceof panelType);
});

test("code of an older version goes on making its own instances", () => {
  const { version, settle } = forwarding();
  const first = version(function Panel() {
    Object.assign(Object(this), { made: "one" });
  });
  settle();
  const second = version(function Panel() {
    Object.assign(Object(this), { made: "two" });
  });
  settle();
  const old = construct({ made: first });
  assert.equal(Object(old).made, "one");
  assert.ok(old instanceof first);
  assert.ok(construct({ made: second }) instanceof second);
});

test("an async function and a generator stay what they are, and refuse new", async () => {
  const { version } = forwarding();
  const load = version(async function load() {
    return 1;
  });
  assert.equal(load.constructor.name, "AsyncFunction");
  assert.ok(!Object.hasOwn(load, "prototype"));
  assert.equal(await load(), 1);
  assert.throws(() => construct({ made: load }), TypeError);

  const count = version(function* count() {
    yield 1;
  });
  Object(count.prototype).extra = "kept";
  const counting = count();
  assert.ok(counting instanceof count);
  assert.equal(Object(counting).extra, "kept");
  assert.equal(Object.getPrototypeOf(count).constructor.name, "GeneratorFunction");
  assert.throws(() => construct({ made: count }), TypeError);
});

test("a function keeps its name, its length and its text, and none of what is added shows", () => {
  const { version } = forwarding();
  const sum = version(function sum(first, second) {
    return [first, second];
  });
  assert.equal(sum.name, "sum");
  assert.equal(sum.length, 2);
  assert.match(String(sum), /^function sum\(first, second\)/u);
  assert.deepEqual(Object.keys(sum), []);
});
