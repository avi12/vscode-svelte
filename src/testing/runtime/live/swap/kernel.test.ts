import assert from "node:assert/strict";
import { test } from "node:test";

import { createStore } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    counter: { count: number };
  }
}

test("a stand-in made before a swap runs the implementation given after it", () => {
  const store = createStore();
  const make = store.delegating({
    name: "greet",
    implementation: (record: { name: string }, punctuation: string) => `hello ${record.name}${punctuation}`
  });
  const held = make({ name: "one" });
  assert.equal(held("!"), "hello one!");

  store.delegating({
    name: "greet",
    implementation: (record: { name: string }, punctuation: string) => `hi ${record.name}${punctuation}`
  });
  assert.equal(held("?"), "hi one?");
});

test("a delegate passes its `this` on", () => {
  const store = createStore();
  const make = store.delegating({
    name: "who",
    implementation(this: { id: number }) {
      return this.id;
    }
  });
  const target = {
    id: 7,
    who: make(undefined)
  };
  assert.equal(target.who(), 7);
});

test("escaped functions keep one identity across swaps, symbols included", () => {
  const store = createStore();
  const key = Symbol("key");
  const first = store.escape({
    prefix: "api",
    functions: {
      run: () => "first",
      [key]: () => "first key"
    }
  });
  const second = store.escape({
    prefix: "api",
    functions: {
      run: () => "second",
      [key]: () => "second key"
    }
  });
  assert.equal(second.run, first.run);
  assert.equal(second[key], first[key]);
  assert.equal(first.run(), "second");
  assert.equal(first[key](), "second key");
});

test("state is made once and handed to every later version", () => {
  const store = createStore();
  const first = store.state({
    name: "counter",
    create: () => ({ count: 1 })
  });
  first.count = 2;
  const second = store.state({
    name: "counter",
    create: () => ({ count: 100 })
  });
  assert.equal(second, first);
  assert.equal(second.count, 2);
});

test("a proxy's traps and a facade's members follow the newest implementation", () => {
  const store = createStore();
  const record = { value: "one" };
  function trapsOf(label: string) {
    return {
      get: (held: typeof record, key: PropertyKey) => `${label} ${String(key)} ${held.value}`
    };
  }
  const target: Record<string, unknown> = {};
  const proxy = store.proxying({
    name: "view",
    traps: trapsOf("first")
  })({
    record,
    target
  });
  const facade = store.facading({
    name: "page",
    get: {
      html: (held: typeof record) => `first ${held.value}`
    },
    set: {
      html(held: typeof record, value: string) {
        held.value = value;
      }
    },
    call: {
      read: (held: typeof record) => held.value
    }
  })(record);
  assert.equal(proxy["anything"], "first anything one");
  assert.equal(facade.html, "first one");

  store.proxying({
    name: "view",
    traps: trapsOf("second")
  });
  store.facading({
    name: "page",
    get: {
      html: (held: typeof record) => `second ${held.value}`
    },
    call: {
      read: (held: typeof record) => `second ${held.value}`
    }
  });
  facade.html = "two";
  assert.equal(proxy["anything"], "second anything two");
  assert.equal(facade.html, "second two");
  assert.equal(facade.read(), "second two");
});

test("what a store handed out runs through the kernel that takes its data over", () => {
  const first = createStore();
  const { greet } = first.escape({
    prefix: "taken",
    functions: {
      greet: () => "first"
    }
  });
  const next = createStore(first.data);
  next.escape({
    prefix: "taken",
    functions: {
      greet: () => "next"
    }
  });
  assert.equal(greet(), "next");
});
