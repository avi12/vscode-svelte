// In a `dev` bundle of a notebook renderer that `extends` another. VS Code hooks one into its parent once, so the
// parent is given stand-ins for what the renderer registers: a new version of the bundle takes their place, what the
// old one changed of an object the parent handed it is undone, and the parent's shown outputs are rendered again
import { followBundle } from "./renderer-shell.ts";
import type { ShellParts } from "./renderer-shell.ts";

type Method = (...parameters: unknown[]) => unknown;

/** One call of the renderer into its parent. */
interface Registration {
  /** What the running version passed, empty once it no longer makes the call. */
  passed: unknown[];
  result: unknown;
}

/** A run of a callback the renderer passed, which a new version runs again. */
interface Run {
  registration: Registration;
  position: number;
  parameters: unknown[];
  restore: () => void;
}

/** What a rule chain of `markdown-it` holds. */
type Ruler = Record<"__rules__", object[]> & Record<"__cache__", unknown>;

function isMethod(value: unknown): value is Method {
  return typeof value === "function";
}

/** Whether `value` is something the parent keeps and calls later: a callback, or an object of callbacks. */
function isHook(value: unknown) {
  return isMethod(value) || (typeof value === "object" && value !== null && Object.values(value).some(isMethod));
}

/** What puts an object a callback was given back as it is now: its properties, and a `markdown-it`'s rules. */
function snapshot(target: unknown) {
  if (typeof target !== "object" || target === null) {
    return () => {};
  }

  const parts = Object(target);
  const own = { ...parts };
  const rules: object = { ...parts.renderer?.rules };
  const rulers: Ruler[] = ["core", "block", "inline"]
    .flatMap(name => [parts[name]?.ruler, parts[name]?.ruler2])
    .filter(Boolean);
  const chains = rulers.map(({ __rules__: chain }) => chain.map(rule => ({ ...rule })));
  return () => {
    Object.assign(parts, own);

    const written = parts.renderer?.rules;
    if (written) {
      for (const name of Object.keys(written)) {
        delete written[name];
      }
      Object.assign(written, rules);
    }

    for (const [index, ruler] of rulers.entries()) {
      ruler.__rules__ = (chains[index] ?? []).map(rule => ({ ...rule }));
      ruler.__cache__ = null;
    }
  };
}

/** The `activate` of an extending renderer that takes each new version of its bundle. */
export function hotRendererExtension(parts: ShellParts) {
  return async function activate(context: unknown) {
    const registrations = new Map<string, Registration>();
    /** How often the version being activated called each method, which tells its calls apart. */
    const calls = new Map<string, number>();
    let runs: Run[] = [];
    const parents = new Map<object, object>();
    /** What each parent shows, to render again with the new registrations. */
    const rendered = new Map<
      object,
      {
        render: Method;
        shown: Map<unknown, unknown[]>;
      }
    >();

    function run({ registration, position, parameters }: Omit<Run, "restore">) {
      const passed = registration.passed[position];
      return isMethod(passed) ? passed(...parameters) : undefined;
    }

    /** What the parent keeps in place of an argument: it asks the running version at each call. */
    function standIn({ registration, position }: Pick<Run, "registration" | "position">) {
      const passed = registration.passed[position];
      if (isMethod(passed)) {
        return (...parameters: unknown[]) => {
          const restore = snapshot(parameters[0]);
          runs.push({
            registration,
            position,
            parameters,
            restore
          });
          return run({
            registration,
            position,
            parameters
          });
        };
      }

      if (!isHook(passed)) {
        return passed;
      }

      return new Proxy(Object(passed), {
        get(_, name) {
          const current: unknown = Object(registration.passed[position])[name];
          const isGone = current === undefined && isMethod(Object(passed)[name]);
          if (isGone) {
            return () => undefined;
          }

          return isMethod(current) ? current.bind(registration.passed[position]) : current;
        }
      });
    }

    function register({ key, method, parameters }: { key: string; method: Method; parameters: unknown[] }) {
      const count = calls.get(key) ?? 0;
      calls.set(key, count + 1);
      const name = `${key}#${count}`;
      const known = registrations.get(name);
      if (known) {
        known.passed = parameters;
        return known.result;
      }

      const registration: Registration = {
        passed: parameters,
        result: undefined
      };
      registrations.set(name, registration);
      registration.result = method(
        ...parameters.map((_, position) =>
          standIn({
            registration,
            position
          })
        )
      );
      return registration.result;
    }

    /** Notes what the parent renders from now on: VS Code calls this very object once its extensions are in. */
    function watch(parent: object) {
      const { renderOutputItem: render } = Object(parent);
      if (!isMethod(render)) {
        return;
      }

      const shown = new Map<unknown, unknown[]>();
      const bound = render.bind(parent);
      rendered.set(parent, {
        render: bound,
        shown
      });
      Object.assign(parent, {
        renderOutputItem(...parameters: unknown[]) {
          shown.set(Object(parameters[0]).id, parameters);
          return bound(...parameters);
        }
      });
    }

    function wrap({ id, parent }: { id: string; parent: object }) {
      const found = parents.get(parent);
      if (found) {
        return found;
      }

      watch(parent);
      const wrapped = new Proxy(parent, {
        get(target, name) {
          const value: unknown = Object(target)[name];
          if (!isMethod(value)) {
            return value;
          }

          const method = value.bind(target);
          return (...parameters: unknown[]) =>
            parameters.some(isHook)
              ? register({
                  key: `${id}.${String(name)}`,
                  method,
                  parameters
                })
              : method(...parameters);
        }
      });
      parents.set(parent, wrapped);
      return wrapped;
    }

    const standing = Object.create(Object(context), {
      getRenderer: {
        async value(id: string) {
          const parent: unknown = await Object(context).getRenderer(id);
          return typeof parent === "object" && parent !== null
            ? wrap({
                id,
                parent
              })
            : parent;
        }
      }
    });

    let running: unknown;
    await followBundle({
      parts,
      async take(module) {
        const before = runs;
        const isAgain = running !== undefined;
        // A call the parent has not seen yet runs while the module activates, and is noted here
        runs = [];

        if (running !== undefined) {
          Object(running).dispose?.();

          for (const { restore } of before.toReversed()) {
            restore();
          }
          for (const registration of registrations.values()) {
            registration.passed = [];
          }
        }

        calls.clear();
        running = module;
        await module.activate(standing);

        for (const { registration, position, parameters } of before) {
          runs.push({
            registration,
            position,
            parameters,
            restore: snapshot(parameters[0])
          });
          run({
            registration,
            position,
            parameters
          });
        }

        if (isAgain) {
          const outputs = [...rendered.values()];
          await Promise.all(
            outputs.flatMap(({ render, shown }) => [...shown.values()].map(parameters => render(...parameters)))
          );
        }
      }
    });
  };
}
