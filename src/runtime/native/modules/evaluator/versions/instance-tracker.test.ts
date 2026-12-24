import assert from "node:assert/strict";
import { test } from "node:test";

import { createInstanceTracker, FIELDS_METHOD } from "./instance-tracker.ts";

const MODULE_ID = "/panel.ts";
const NAME = "Panel";

type Tracker = ReturnType<typeof createInstanceTracker>;
type Versioned = Parameters<Tracker["replace"]>[0]["next"];

/** Tells of an instance as it is built, as the field that the emitter puts first in a class does. */
function track({
  tracker,
  instance,
  name = NAME,
  hasPrivate = false
}: {
  tracker: Tracker;
  instance: object;
  name?: string;
  hasPrivate?: boolean;
}) {
  tracker.track({
    id: MODULE_ID,
    name,
    instance,
    hasPrivate
  });
}

/** Declares the newest version of a class, as the line that the emitter puts after a class does. */
function declare({ tracker, next, name = NAME }: { tracker: Tracker; next: Versioned; name?: string }) {
  const { migrated, kept } = tracker.replace({
    id: MODULE_ID,
    name,
    next
  });
  return {
    migrated,
    kept
  };
}

/** A version of the class, whose instances say which it is. */
function panel({
  tracker,
  version,
  isFrozen = false,
  hasPrivate = false
}: {
  tracker: Tracker;
  version: string;
  isFrozen?: boolean;
  hasPrivate?: boolean;
}) {
  return class Panel {
    static made = version;
    constructor() {
      track({
        tracker,
        instance: this,
        hasPrivate
      });

      if (isFrozen) {
        Object.freeze(this);
      }
    }

    version() {
      return version;
    }

    static [FIELDS_METHOD](target: Record<string, unknown>) {
      target["filled"] ??= version;
    }
  };
}

function filledOf(instance: object) {
  return Object(instance).filled;
}

test("a live instance moves to each new version, and gets the fields it lacks", () => {
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one"
  });
  declare({
    tracker,
    next: first
  });
  const instance = new first();
  for (const version of ["two", "three", "four"]) {
    const next = panel({
      tracker,
      version
    });
    assert.deepEqual(
      declare({
        tracker,
        next
      }),
      {
        migrated: 1,
        kept: 0
      }
    );
    assert.equal(instance.version(), version);
    assert.ok(instance instanceof next);
  }
  // What it already held stays: only what it lacks is filled in
  assert.equal(filledOf(instance), "two");
});

test("instances of a subclass keep its own methods as the class it extends changes, three times over", () => {
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one"
  });
  declare({
    tracker,
    next: first
  });
  const wide = class extends first {
    own() {
      return `own of ${this.version()}`;
    }
  };
  const instances = [new wide(), new wide()];
  for (const version of ["two", "three", "four"]) {
    const next = panel({
      tracker,
      version
    });
    assert.deepEqual(
      declare({
        tracker,
        next
      }),
      {
        migrated: 2,
        kept: 0
      }
    );
    for (const instance of instances) {
      assert.equal(instance.own(), `own of ${version}`);
      assert.ok(instance instanceof wide);
      assert.ok(instance instanceof next);
    }
    assert.equal(wide.made, version);
  }
  assert.equal(new wide().own(), "own of four");
});

test("a frozen instance stays with its version, and does not stop the swap", () => {
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one",
    isFrozen: true
  });
  declare({
    tracker,
    next: first
  });
  const instance = new first();
  assert.deepEqual(
    declare({
      tracker,
      next: panel({
        tracker,
        version: "two"
      })
    }),
    {
      migrated: 0,
      kept: 1
    }
  );
  assert.equal(instance.version(), "one");
  // It is told of once, at the swap that left it behind
  assert.deepEqual(
    declare({
      tracker,
      next: panel({
        tracker,
        version: "three"
      })
    }),
    {
      migrated: 0,
      kept: 0
    }
  );
});

test("an instance that holds #private members stays, also as one of a subclass that has none", () => {
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one",
    hasPrivate: true
  });
  declare({
    tracker,
    next: first
  });
  const wide = class Wide extends first {
    constructor() {
      super();
      track({
        tracker,
        instance: this,
        name: "Wide"
      });
    }
  };
  declare({
    tracker,
    next: wide,
    name: "Wide"
  });
  const instance = new wide();
  const next = panel({
    tracker,
    version: "two",
    hasPrivate: true
  });
  assert.deepEqual(
    declare({
      tracker,
      next
    }),
    {
      migrated: 0,
      kept: 1
    }
  );
  assert.deepEqual(
    declare({
      tracker,
      next: class Wide extends next {},
      name: "Wide"
    }),
    {
      migrated: 0,
      kept: 1
    }
  );
  assert.equal(instance.version(), "one");
});

test("a field whose initializer throws does not stop the swap", context => {
  const reported = context.mock.method(console, "error", () => {});
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one"
  });
  declare({
    tracker,
    next: first
  });
  const instance = new first();
  const next = class Panel {
    static [FIELDS_METHOD]() {
      throw new Error("no value");
    }
  };
  assert.deepEqual(
    declare({
      tracker,
      next
    }),
    {
      migrated: 1,
      kept: 0
    }
  );
  assert.ok(instance instanceof next);
  assert.equal(reported.mock.callCount(), 1);
});

test("a module that did not run through leaves the instances as they were, and the next version moves them", () => {
  const tracker = createInstanceTracker();
  const first = panel({
    tracker,
    version: "one"
  });
  declare({
    tracker,
    next: first
  });
  const wide = class extends first {};
  const instances = [new first(), new wide()];
  declare({
    tracker,
    next: panel({
      tracker,
      version: "broken"
    })
  });
  tracker.settle({
    id: MODULE_ID,
    isApplied: false
  });
  assert.deepEqual(
    instances.map(instance => instance.version()),
    ["one", "one"]
  );
  assert.equal(wide.made, "one");
  assert.ok(instances.every(instance => instance instanceof first));

  declare({
    tracker,
    next: panel({
      tracker,
      version: "repaired"
    })
  });
  assert.deepEqual(
    instances.map(instance => instance.version()),
    ["repaired", "repaired"]
  );
});
