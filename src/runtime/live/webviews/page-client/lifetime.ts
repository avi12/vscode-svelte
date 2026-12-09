// What a page's scripts leave behind in its window: their listeners and timers, which end before they run again. It is
// sent into the page as text: it may use nothing outside itself

/** A timer function of the window, as this replaces it. */
interface Scheduler {
  schedule(callback: (...args: unknown[]) => void, ...rest: unknown[]): unknown;
}

/** Notes what the page's scripts start, to end it before they run again. */
export function trackLifetime() {
  const schedulers: Record<"setTimeout" | "setInterval" | "requestAnimationFrame", Scheduler["schedule"]> = globalThis;
  function isGlobal(name: string): name is keyof typeof globalThis & string {
    return name in globalThis;
  }

  let generation = 0;

  const undo: (() => void)[] = [];
  /** Listeners for a load that already happened */
  let ready: (() => void)[] | undefined;
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) => {
      const isLoad = type === "load" || type === "DOMContentLoaded";
      if (ready && isLoad) {
        ready.push(() => {
          const event = new Event(type);
          if (typeof listener === "function") {
            listener.call(target, event);
          } else {
            listener.handleEvent(event);
          }
        });
        return;
      }

      undo.push(() => target.removeEventListener(type, listener, options));
      add(type, listener, options);
    };
  }
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"] as const) {
    const real = schedulers[name].bind(globalThis);
    schedulers[name] = (callback: (...args: unknown[]) => void, ...rest: unknown[]) => {
      const born = generation;
      return real(
        (...args: unknown[]) => {
          if (born === generation) {
            callback(...args);
          }
        },
        ...rest
      );
    };
  }

  return {
    /** Ends what the scripts started. */
    end() {
      generation += 1;
      for (const remove of undo.splice(0)) {
        remove();
      }

      for (const name of Object.keys(window.constructor.prototype).concat(Object.keys(window))) {
        const isHandler = name.startsWith("on") && isGlobal(name) && typeof globalThis[name] === "function";
        if (isHandler) {
          Object.assign(globalThis, { [name]: null });
        }
      }

      ready = [];
      return generation;
    },
    /** Calls what the new scripts left waiting for the page to load. */
    loaded() {
      const waiting = ready ?? [];
      ready = undefined;
      for (const call of waiting) {
        call();
      }

      globalThis.onload?.call(window, new Event("load"));
    }
  };
}
