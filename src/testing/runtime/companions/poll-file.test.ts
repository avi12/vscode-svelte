// A polled file is a change only when its contents differ, however often its stat does

import assert from "node:assert/strict";
import { test } from "node:test";

import { pollContents } from "#runtime/companions/poll-file.cjs";

/** A file system of one file, whose polls the test makes itself. */
function fakeSystem(initial: string | undefined) {
  let content = initial;
  let listener: ((stat: { mtimeMs: number; size: number }) => void) | undefined;
  let reads = 0;
  let clock = 0;
  return {
    reads: () => reads,
    system: {
      watchFile(_file: string, _options: unknown, next: typeof listener) {
        listener = next;
      },
      unwatchFile() {
        listener = undefined;
      },
      readFileSync() {
        reads += 1;

        if (content === undefined) {
          throw new Error("ENOENT");
        }

        return Buffer.from(content);
      }
    },
    isWatching: () => listener !== undefined,
    /** Writes `next` (or only touches the file, when it is the same) and polls. */
    write(next: string | undefined, { isTouch = true }: { isTouch?: boolean } = {}) {
      content = next;
      clock += isTouch ? 1 : 0;
      listener?.({
        mtimeMs: clock,
        size: next?.length ?? 0
      });
    }
  };
}

test("a look is skipped by the stat, then by the contents", () => {
  const fake = fakeSystem("one");
  let changes = 0;
  const stop = pollContents({
    file: "plan.json",
    onChange: () => (changes += 1),
    system: Object(fake.system)
  });
  const afterStart = fake.reads();
  fake.write("one");
  assert.equal(changes, 0, "touched, not changed");
  fake.write("two");
  assert.equal(changes, 1);
  const afterChange = fake.reads();
  fake.write("two", { isTouch: false });
  assert.equal(fake.reads(), afterChange, "the same stat is not read");
  fake.write("six");
  fake.write("six");
  assert.equal(changes, 2, "a duplicate poll is one change");
  assert.ok(afterStart > 0);
  stop();
  assert.equal(fake.isWatching(), false);
});

test("a file that appears or goes is a change", () => {
  const fake = fakeSystem(undefined);
  let changes = 0;
  pollContents({
    file: "announced.json",
    onChange: () => (changes += 1),
    system: Object(fake.system)
  });
  fake.write("{}");
  assert.equal(changes, 1);
  fake.write(undefined);
  assert.equal(changes, 2);
});
