import assert from "node:assert/strict";
import { test } from "node:test";

import { removeNatives } from "#testing/es/natives.ts";

import { install as installAsyncDisposableStack } from "./async-disposable-stack.ts";
import { install as installAsyncIteratorDisposal } from "./async-iterators.ts";
import { install as installDisposableStack } from "./disposable-stack.ts";
import { install as installIteratorDisposal } from "./iterators.ts";
import { install as installSuppressedError } from "./suppressed-error.ts";
import { install as installSymbols } from "./symbols.ts";

removeNatives([
  "Iterator.prototype[Symbol.dispose]",
  "AsyncIterator.prototype[Symbol.asyncDispose]",
  "SuppressedError",
  "DisposableStack",
  "AsyncDisposableStack"
]);
installSymbols();
installIteratorDisposal();
installAsyncIteratorDisposal();
installSuppressedError();
installDisposableStack();
installAsyncDisposableStack();

test("a stack disposes of everything in reverse, once", () => {
  const order: string[] = [];
  const stack = new DisposableStack();
  stack.use({ [Symbol.dispose]: () => order.push("used") });
  assert.equal(
    stack.adopt("adopted", value => order.push(value)),
    "adopted"
  );
  stack.defer(() => order.push("deferred"));
  stack.dispose();
  stack.dispose();
  assert.deepEqual(order, ["deferred", "adopted", "used"]);
  assert.equal(stack.disposed, true);
  assert.throws(() => stack.defer(() => {}), ReferenceError);
});

test("a moved stack leaves its resources to the new one", () => {
  let count = 0;
  const stack = new DisposableStack();
  stack.defer(() => count++);
  const moved = stack.move();
  stack.dispose();
  assert.deepEqual([stack.disposed, count], [true, 0]);
  moved[Symbol.dispose]();
  assert.equal(count, 1);
});

test("a second error suppresses the first and keeps it", () => {
  const stack = new DisposableStack();
  stack.defer(() => {
    throw new Error("second");
  });
  stack.defer(() => {
    throw new Error("first");
  });
  assert.throws(
    () => stack.dispose(),
    error =>
      error instanceof SuppressedError && error.error.message === "second" && error.suppressed.message === "first"
  );
});

test("an asynchronous stack waits for each, and takes a synchronous resource too", async () => {
  const order: string[] = [];
  const stack = new AsyncDisposableStack();
  stack.use({ [Symbol.dispose]: () => order.push("synchronous") });
  stack.use({
    async [Symbol.asyncDispose]() {
      await Promise.resolve();
      order.push("asynchronous");
    }
  });
  await stack.disposeAsync();
  assert.deepEqual(order, ["asynchronous", "synchronous"]);
});

test("the statements that dispose of a variable close an iterator", () => {
  const closed: string[] = [];
  function* numbers() {
    try {
      yield 1;
    } finally {
      closed.push("closed");
    }
  }

  {
    using values = numbers();
    assert.equal(values.next().value, 1);
  }

  assert.deepEqual(closed, ["closed"]);
});
