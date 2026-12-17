import assert from "node:assert/strict";
import { test } from "node:test";

import { createInstanceTracker, FIELDS_METHOD } from "./instance-tracker.ts";

const MODULE_ID = "/panel.ts";

/** A field of an instance. */
function fieldOf({ instance, name }: { instance: object; name: string }) {
  const holder = new Map(Object.entries(instance));
  return holder.get(name);
}

/** What the emitter writes for a class: the symbol-keyed field, and the static method that fills in public fields. */
function declare({ extra, hasPrivate = false }: { extra?: string; hasPrivate?: boolean }) {
  const tracker = createInstanceTracker();
  const classes: object[] = [];
  const first = class Panel {
    title = "one";
    constructor() {
      tracker.track({
        id: MODULE_ID,
        name: "Panel",
        instance: this,
        hasPrivate
      });
    }
  };
  tracker.replace({
    id: MODULE_ID,
    name: "Panel",
    next: first
  });
  const instance = new first();
  classes.push(instance);
  const second = class Panel {
    title = "two";
    badge = extra;
    describe() {
      return `${this.title}/${this.badge}`;
    }

    static [FIELDS_METHOD](target: Record<string, unknown>) {
      if (!("badge" in target)) {
        target["badge"] = extra;
      }
    }
  };
  const report = tracker.replace({
    id: MODULE_ID,
    name: "Panel",
    next: second
  });
  return {
    instance,
    report,
    second
  };
}

test("a live instance moves to the new class and gets the fields it lacks", () => {
  const { instance, report, second } = declare({ extra: "new" });
  assert.equal(Object.getPrototypeOf(instance), second.prototype);
  assert.equal(
    fieldOf({
      instance,
      name: "badge"
    }),
    "new"
  );
  // What it already held stays: only what it lacks is filled in
  assert.equal(
    fieldOf({
      instance,
      name: "title"
    }),
    "one"
  );
  assert.deepEqual(report, {
    name: "Panel",
    migrated: 1,
    kept: 0
  });
});

test("an instance of a class with #private members stays where it is and is reported", () => {
  const { instance, report, second } = declare({
    extra: "new",
    hasPrivate: true
  });
  assert.notEqual(Object.getPrototypeOf(instance), second.prototype);
  assert.deepEqual(report, {
    name: "Panel",
    migrated: 0,
    kept: 1
  });
});
