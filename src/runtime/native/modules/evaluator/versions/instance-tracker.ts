// Keeps the live instances of the classes of swappable modules, so that a new version of a class reaches them: an
// instance moves to the new prototype and gets the public fields the new class has and it lacks. Nothing here knows
// of an engine: an evaluator hands over what the emitted code asks for (`__vite_ssr_track__`, `__vite_ssr_class__`)

/** The key of the field the emitter puts first in a class, and of the static method that fills in fields. */
export const FIELDS_METHOD = Symbol.for("vscode-svelte.fields");

type Constructor = abstract new (...args: never[]) => object;

interface TrackedInstance {
  ref: WeakRef<object>;
  /** Whether it holds `#private` members of the class, which belong to the version that made them. */
  isPrivate: boolean;
  /** Whether it holds those of a class that this one extends. */
  isParentPrivate: boolean;
}

interface TrackedClass {
  /** What the class has used since it was last replaced. */
  current: Constructor | undefined;
  instances: Set<TrackedInstance>;
}

/** A replacement of one version of a class by the next. */
interface Replacement {
  previous: Constructor;
  next: Constructor;
  /** Takes what puts back each step. */
  undo: (() => void)[];
}

/** What the tracker says of a swap, to be logged by whoever holds it. */
export interface MigrationReport {
  name: string;
  migrated: number;
  /** Instances that stay on the old class: they hold `#private` members of it, or are frozen. */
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

/** Points `child` at another prototype; answers whether it could, as what is frozen keeps the one it has. */
function point({ child, to, undo }: { child: object; to: object | null; undo: Replacement["undo"] }) {
  const from: unknown = Object.getPrototypeOf(child);
  const isMovable = Object.isExtensible(child);
  if (isMovable) {
    Object.setPrototypeOf(child, to);
    undo.push(() => {
      if (Object.isExtensible(child)) {
        Object.setPrototypeOf(child, Object(from));
      }
    });
  }

  return isMovable;
}

/**
 * Moves an instance to the next version. For one of a subclass, that is to move the subclass, as the instance is still
 * its own; the next instance of it then finds it moved.
 */
function moveInstance({ instance, replacement }: { instance: object; replacement: Replacement }) {
  const { previous, next, undo } = replacement;
  const child = childOf({
    instance,
    prototype: previous.prototype
  });
  if (child === undefined) {
    return true;
  }

  const isMoved = point({
    child,
    to: next.prototype,
    undo
  });
  const subclass: unknown = Object.getOwnPropertyDescriptor(child, "constructor")?.value;
  const isExtending = isMoved && typeof subclass === "function" && Object.getPrototypeOf(subclass) === previous;
  if (isExtending) {
    // What `super` calls, and where the subclass finds the static members it inherits
    point({
      child: subclass,
      to: next,
      undo
    });
  }

  return isMoved;
}

/** Gives an instance the public fields of `next` it lacks. An initializer that throws costs it a field, not the swap. */
function fillFields({ instance, next }: { instance: object; next: Constructor }) {
  const fill: unknown = Object(next)[FIELDS_METHOD];
  const isFillable = typeof fill === "function" && Object.isExtensible(instance);
  if (!isFillable) {
    return;
  }

  try {
    fill.call(next, instance);
  } catch (error) {
    console.error(`A live instance of ${next.name} lacks a field of the new version`, error);
  }
}

/**
 * Tracks instances by (module, class name).
 * @example
 *   const tracker = createInstanceTracker();
 *   tracker.track({ id, name: "Panel", instance: this, hasPrivate: false });
 *   const report = tracker.replace({ id, name: "Panel", next: PanelV2 });
 *   tracker.settle({ id, isApplied: true });
 */
export function createInstanceTracker() {
  const classes = new Map<string, TrackedClass>();
  /** The instances that hold `#private` members of a tracked class. */
  const privates = new WeakSet();
  /** By module, what puts its classes back, until it is known whether the module runs through. */
  const undos = new Map<string, Replacement["undo"]>();

  function entry({ id, name }: { id: string; name: string }) {
    const key = `${id}\0${name}`;
    const known = classes.get(key);
    if (known) {
      return known;
    }

    const made: TrackedClass = {
      current: undefined,
      instances: new Set()
    };
    classes.set(key, made);
    return made;
  }

  return {
    /** An instance was constructed; what the emitted field initializer calls, first that of the class at the bottom. */
    track({ id, name, instance, hasPrivate }: { id: string; name: string; instance: object; hasPrivate: boolean }) {
      const tracked = entry({
        id,
        name
      });
      tracked.instances.add({
        ref: new WeakRef(instance),
        isPrivate: hasPrivate,
        isParentPrivate: privates.has(instance)
      });

      if (hasPrivate) {
        privates.add(instance);
      }
    },
    /**
     * A version of the class was declared. The instances of the one before move to it, those of its subclasses among
     * them, and what they lack of its public fields is filled in. The ones that hold `#private` members of a class that
     * would change, and the frozen ones, stay.
     */
    replace({ id, name, next }: { id: string; name: string; next: Constructor }) {
      const tracked = entry({
        id,
        name
      });
      const report: MigrationReport = {
        name,
        migrated: 0,
        kept: 0
      };
      const previous = tracked.current;
      tracked.current = next;

      if (previous === undefined || previous === next) {
        return report;
      }

      const undo = undos.get(id) ?? [];
      undos.set(id, undo);
      undo.push(() => {
        tracked.current = previous;
      });
      const isParentChanged = Object.getPrototypeOf(previous.prototype) !== Object.getPrototypeOf(next.prototype);
      for (const held of tracked.instances) {
        const instance = held.ref.deref();
        const isCurrent =
          instance !== undefined &&
          (Object.prototype.isPrototypeOf.call(previous.prototype, instance) ||
            Object.prototype.isPrototypeOf.call(next.prototype, instance));
        if (!isCurrent) {
          // Collected, or left behind by an earlier swap
          tracked.instances.delete(held);
          continue;
        }

        const isBound = held.isPrivate || (held.isParentPrivate && isParentChanged);
        const isMoved =
          !isBound &&
          moveInstance({
            instance,
            replacement: {
              previous,
              next,
              undo
            }
          });
        if (!isMoved) {
          report.kept += 1;
          continue;
        }

        fillFields({
          instance,
          next
        });
        report.migrated += 1;
      }
      return report;
    },
    /** Whether the module that declared the new versions ran through. When it did not, all is as it was before. */
    settle({ id, isApplied }: { id: string; isApplied: boolean }) {
      const undo = undos.get(id) ?? [];
      undos.delete(id);

      if (isApplied) {
        return;
      }

      for (const putBack of undo.toReversed()) {
        putBack();
      }
    }
  };
}
