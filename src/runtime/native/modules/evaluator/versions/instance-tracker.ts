// Keeps the live instances of the classes of swappable modules, so that a new version of a class reaches them: once a
// swap is over, an instance moves to the new prototype and gets the public fields the new class has and it lacks.
// Until then it stays what it was made as, so the outgoing generation disposes it with the code that set it up

import { fillFields, hasPrivateMembers } from "./emitted-class.ts";
import type { TurnOver } from "./module-runs.ts";

/** A class, whatever its constructor takes. */
export type Constructor = abstract new (...args: never[]) => object;

/** How many instances of a class may be noted before the ones that were collected are looked for. */
const FIRST_SWEEP = 1024;
/** How many live instances a class may have and still be followed: past it `new` costs what it does without `dev`. */
const MAX_INSTANCES = 10_000;

/** The instances that a swap moved to another version of a class. */
type Moved = WeakSet<object>;

interface TrackedClass {
  refs: WeakRef<object>[];
  /** At how many of them the collected ones are dropped. */
  sweepAt: number;
  /** Whether it had more instances than are followed, so none is. */
  isStopped: boolean;
  /** Whether the author was told so. */
  isTold: boolean;
}

/** A replacement of one version of a class by the next. */
interface Replacement {
  previous: Constructor;
  next: Constructor;
}

/** What the tracker says of a swap, to be logged by whoever holds it. */
export interface MigrationReport {
  id: string;
  name: string;
  migrated: number;
  /** Instances that stay on the old class: `#private` members came or went with the version, or they are frozen. */
  kept: number;
}

/**
 * What sits right below `prototype` in the prototype chain of an instance: the instance itself, or the `prototype` of
 * the subclass that made it, wherever that is declared. Nothing when the chain does not hold `prototype`.
 */
function childOf({ instance, prototype }: { instance: object; prototype: object }) {
  let child = instance;
  for (;;) {
    const parent: unknown = Object.getPrototypeOf(child);
    if (parent === prototype) {
      return child;
    }

    const isObject = (typeof parent === "object" || typeof parent === "function") && parent !== null;
    if (!isObject) {
      return undefined;
    }

    child = parent;
  }
}

/**
 * Moves an instance to the next version. For one of a subclass, that is to move the subclass, as the instance is still
 * its own; the next instance of it then finds it moved.
 * @returns Whether it could, as what is frozen keeps the prototype it has
 */
function moveInstance({ instance, previous, next }: Replacement & { instance: object }) {
  const child = childOf({
    instance,
    prototype: previous.prototype
  });
  if (child === undefined) {
    return true;
  }

  if (!Object.isExtensible(child)) {
    return false;
  }

  Object.setPrototypeOf(child, next.prototype);
  const subclass: unknown = Object.getOwnPropertyDescriptor(child, "constructor")?.value;
  const isExtending =
    typeof subclass === "function" && Object.getPrototypeOf(subclass) === previous && Object.isExtensible(subclass);
  if (isExtending) {
    // What `super` calls, and where the subclass finds the static members it inherits
    Object.setPrototypeOf(subclass, next);
  }

  return true;
}

/** A class and the ones it extends. */
function lineageOf(type: Constructor) {
  const lineage = new Set<Constructor>();
  let ancestor: unknown = type;
  while (typeof ancestor === "function") {
    lineage.add(Object(ancestor));
    ancestor = Object.getPrototypeOf(ancestor);
  }
  return lineage;
}

/** Whether `#private` members come or go between two versions: they cannot be given to an instance, nor taken along. */
function isBound({ previous, next }: Replacement) {
  const changed = lineageOf(previous).symmetricDifference(lineageOf(next));
  return [...changed].some(hasPrivateMembers);
}

/** Drops the instances that were collected, or all of them when too many live. */
function sweep(tracked: TrackedClass) {
  const live = tracked.refs.filter(ref => ref.deref() !== undefined);
  tracked.isStopped = live.length > MAX_INSTANCES;
  tracked.refs = tracked.isStopped ? [] : live;
  tracked.sweepAt = Math.max(FIRST_SWEEP, live.length * 2);
}

/** Tells the author once that a class is not followed. */
function tellStopped({ tracked, name }: { tracked: TrackedClass; name: string }) {
  if (!tracked.isTold) {
    tracked.isTold = true;
    console.warn(
      `The class ${name} had more than ${MAX_INSTANCES} instances at once, so an instance keeps the version that made it`
    );
  }
}

/** Moves the instances of the older versions of one class to the newest; they are the ones followed from then on. */
function migrate({
  tracked,
  older,
  next,
  moved
}: {
  tracked: TrackedClass;
  older: Constructor[];
  next: Constructor;
  moved: Moved;
}) {
  const replacements = older.map(previous => ({
    previous,
    next,
    isStaying: isBound({
      previous,
      next
    })
  }));
  let migrated = 0;
  let kept = 0;
  tracked.refs = tracked.refs.filter(ref => {
    const instance = ref.deref();
    if (instance === undefined) {
      return false;
    }

    const replacement = replacements.find(({ previous }) =>
      Object.prototype.isPrototypeOf.call(previous.prototype, instance)
    );
    if (replacement === undefined) {
      // Of the newest version, or left behind by an earlier swap
      const isOfNext = Object.prototype.isPrototypeOf.call(next.prototype, instance);
      const isTakenAlong = isOfNext && moved.has(instance);
      if (isTakenAlong) {
        // Its subclass, of a module that settled first, took it along, without the fields of this class
        fillFields({
          instance,
          next
        });
      }

      return isOfNext;
    }

    const isMoved =
      !replacement.isStaying &&
      moveInstance({
        ...replacement,
        instance
      });
    if (!isMoved) {
      kept += 1;
      return false;
    }

    fillFields({
      instance,
      next
    });
    moved.add(instance);
    migrated += 1;
    return true;
  });
  return {
    migrated,
    kept
  };
}

/**
 * Tracks instances by module and class name.
 * @example
 *   const tracker = createInstanceTracker();
 *   const track = tracker.trackerOf(id);
 *   track(new Panel(), "Panel");
 *   const reports = tracker.turnOver({ id, older, newest });
 */
export function createInstanceTracker() {
  const modules: Map<string, Map<string, TrackedClass>> = new Map();
  const moved: Moved = new WeakSet();
  return {
    /** What a module's classes call with each instance as it is constructed, first that of the class at the bottom. */
    trackerOf(id: string) {
      const classes = modules.get(id) ?? new Map<string, TrackedClass>();
      modules.set(id, classes);
      return (instance: object, name: string) => {
        let tracked = classes.get(name);
        if (tracked === undefined) {
          tracked = {
            refs: [],
            sweepAt: FIRST_SWEEP,
            isStopped: false,
            isTold: false
          };
          classes.set(name, tracked);
        }

        if (tracked.isStopped) {
          return;
        }

        tracked.refs.push(new WeakRef(instance));

        if (tracked.refs.length >= tracked.sweepAt) {
          sweep(tracked);
        }
      };
    },
    /**
     * A swap is over. The instances of the older versions of a module's classes move to the newest, those of their
     * subclasses among them, and what they lack of its public fields is filled in. The ones whose `#private` members
     * the newest does not share, and the frozen ones, stay.
     */
    turnOver({ id, older, newest }: TurnOver) {
      const reports: MigrationReport[] = [];
      const classes = modules.get(id) ?? new Map<string, TrackedClass>();
      for (const [name, tracked] of classes) {
        const next = newest.classes.get(name);
        if (next === undefined) {
          classes.delete(name);
          continue;
        }

        if (tracked.isStopped) {
          tellStopped({
            tracked,
            name
          });
          continue;
        }

        const { migrated, kept } = migrate({
          tracked,
          older: older.flatMap(run => run.classes.get(name) ?? []),
          next,
          moved
        });
        if (migrated + kept > 0) {
          reports.push({
            id,
            name,
            migrated,
            kept
          });
        }
      }
      return reports;
    }
  };
}
