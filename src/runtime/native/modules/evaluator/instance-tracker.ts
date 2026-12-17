// Keeps the live instances of the classes of swappable modules, so that a new version of a class reaches them: an
// instance moves to the new prototype and gets the public fields the new class has and it lacks. Nothing here knows
// of an engine: an evaluator hands over what the emitted code asks for (`__vite_ssr_track__`, `__vite_ssr_class__`)

/** The key of the field the emitter puts first in a class, and of the static method that fills in fields. */
export const FIELDS_METHOD = Symbol.for("vscode-svelte.fields");

type Constructor = abstract new (...args: never[]) => object;

interface TrackedClass {
  /** What the class has used since it was last replaced. */
  current: Constructor | undefined;
  instances: Set<WeakRef<object>>;
  /** Whether instances of it hold `#private` members, which belong to the class that made them. */
  isPrivate: boolean;
}

/** What the tracker says of a swap, to be logged by whoever holds it. */
export interface MigrationReport {
  name: string;
  migrated: number;
  /** Instances that stay on the old class, because it has `#private` members. */
  kept: number;
}

/**
 * Tracks instances by (module, class name).
 * @example
 *   const tracker = createInstanceTracker();
 *   tracker.track({ id, name: "Panel", instance: this, hasPrivate: false });
 *   const report = tracker.replace({ id, name: "Panel", next: PanelV2 });
 */
export function createInstanceTracker() {
  const classes = new Map<string, TrackedClass>();

  function entry({ id, name }: { id: string; name: string }) {
    const key = `${id}\0${name}`;
    const known = classes.get(key);
    if (known) {
      return known;
    }

    const made: TrackedClass = {
      current: undefined,
      instances: new Set(),
      isPrivate: false
    };
    classes.set(key, made);
    return made;
  }

  return {
    /** An instance was constructed; what the emitted field initializer calls. */
    track({ id, name, instance, hasPrivate }: { id: string; name: string; instance: object; hasPrivate: boolean }) {
      const tracked = entry({
        id,
        name
      });
      tracked.isPrivate = hasPrivate;
      tracked.instances.add(new WeakRef(instance));
    },
    /**
     * A version of the class was declared. The instances of the one before move to it, unless they hold `#private`
     * members, and what they lack of its public fields is filled in.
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

      for (const ref of tracked.instances) {
        const instance = ref.deref();
        if (instance === undefined) {
          tracked.instances.delete(ref);
          continue;
        }

        if (tracked.isPrivate) {
          report.kept += 1;
          continue;
        }

        Object.setPrototypeOf(instance, next.prototype);
        const fill: unknown = Object(next)[FIELDS_METHOD];
        if (typeof fill === "function") {
          fill.call(next, instance);
        }

        report.migrated += 1;
      }
      return report;
    }
  };
}
