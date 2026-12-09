// `import.meta.hot` of the host modules, as Vite defines it: what a module accepts goes to the server, which then names
// it as the boundary of an update, and the module's callbacks take the new version

import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isFunction } from "#runtime/shared/zod/shapes.ts";

/** The global by which each graph's modules reach their hot contexts. */
const HOT_REGISTRY = "vscodeHotContexts";

// A method's parameter is checked both ways, so a module's own callback, which names what it takes, fits
type Callback = { take(value: unknown): unknown }["take"];

interface Acceptance {
  dependencies: string[] | undefined;
  callback: Callback | undefined;
}
interface Registered {
  acceptances: Acceptance[];
  disposes: Callback[];
  listeners: [string, Callback][];
}

const isRegistry = lazyGuard(z => z.custom<Map<string, (id: string) => unknown>>(value => value instanceof Map));

/** The hot records of every module, shared by all versions of the runtime. */
export function hotRegistry() {
  const found: unknown = Object.getOwnPropertyDescriptor(globalThis, HOT_REGISTRY)?.value;
  if (isRegistry(found)) {
    return found;
  }

  const made = new Map<string, (id: string) => unknown>();
  Object.assign(globalThis, { [HOT_REGISTRY]: made });
  return made;
}

/**
 * What hands a module's new version to a callback: for a list of dependencies a list, with only that one filled in.
 */
function givenTo({
  callback,
  dependencies,
  id
}: {
  callback: Callback;
  dependencies: string[] | undefined;
  id: string;
}) {
  function given(module: unknown) {
    const isListed = dependencies !== undefined && dependencies.length > 1;
    return callback(isListed ? dependencies.map(known => (known === id ? module : undefined)) : module);
  }
  return given;
}

/** The line that gives a module its `import.meta.hot`. */
export function hotPreamble({ token, id }: { token: string; id: string }) {
  return `import.meta.hot=globalThis.${HOT_REGISTRY}.get(${JSON.stringify(token)})(${JSON.stringify(id)});`;
}

/** Makes the `import.meta.hot` object of each module. */
export function createHotContexts({
  accepts,
  invalidate,
  send
}: {
  accepts: (accepted: { id: string; dependency: string | null }) => void;
  invalidate: (id: string) => void;
  /** To the plugins. */
  send: (payload: { event: string; data?: unknown }) => void;
}) {
  /** What the running version of each module registered. */
  const records: Map<string, Registered> = new Map();
  /** What each module keeps between its versions. */
  const data: Map<string, object> = new Map();

  /** The context of a version of the module that is about to run. */
  function contextOf(id: string) {
    const record: Registered = {
      acceptances: [],
      disposes: [],
      listeners: []
    };
    records.set(id, record);
    const kept = data.get(id) ?? {};
    data.set(id, kept);
    return {
      data: kept,
      /** Registers what to run when this module, or a dependency it names, is replaced. */
      accept(first?: unknown, callback?: Callback) {
        const isSelf = first === undefined || typeof first === "function";
        const dependencies = isSelf ? undefined : [first].flat().map(String);
        record.acceptances.push({
          dependencies,
          callback: isFunction(first) ? first : callback
        });
        for (const dependency of dependencies ?? [null]) {
          accepts({
            id,
            dependency
          });
        }
      },
      dispose: (dispose: Callback) => record.disposes.push(dispose),
      prune() {},
      decline() {},
      invalidate: () => invalidate(id),
      on(event: string, listener: Callback) {
        record.listeners.push([event, listener]);
      },
      off(event: string, listener: Callback) {
        record.listeners = record.listeners.filter(([known, found]) => known !== event || found !== listener);
      },
      send: (event: string, payload?: unknown) =>
        send({
          event,
          data: payload
        })
    };
  }

  /** Runs the dispose callbacks of a module's running version and forgets what it registered. */
  async function dispose(id: string) {
    const record = records.get(id);
    records.delete(id);
    for (const callback of record?.disposes ?? []) {
      await callback(data.get(id));
    }
  }

  return {
    contextOf,
    dispose,
    /** What takes the new version of `id`, as `acceptedBy` registered it; asked before it is disposed. */
    callbacksOf({ id, acceptedBy }: { id: string; acceptedBy: string }) {
      return (records.get(acceptedBy)?.acceptances ?? []).flatMap(({ dependencies, callback }) => {
        const isMatching = dependencies === undefined ? id === acceptedBy : dependencies.includes(id);
        if (!isMatching || !callback) {
          return [];
        }

        return [
          givenTo({
            callback,
            dependencies,
            id
          })
        ];
      });
    },
    /** A custom event of a plugin. */
    emit({ event, data: payload }: { event: string; data?: unknown }) {
      for (const { listeners } of records.values()) {
        for (const [known, listener] of listeners) {
          if (known === event) {
            listener(payload);
          }
        }
      }
    }
  };
}
