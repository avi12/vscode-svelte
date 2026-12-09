// What a page's scripts leave behind in its window: their listeners and timers, which end before they run again. It is
// sent into the page as text: it may use nothing outside itself

/**
 *
 */
export function trackLifetime() {
  const page = globalThis as any;
  let generation = 0;

  const undo: (() => void)[] = [];
  /** Listeners for a load that already happened */
  let ready: (() => void)[] | undefined;
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = (type: string, listener: any, options: any) => {
      const isLoad = type === "load" || type === "DOMContentLoaded";
      if (ready && isLoad) {
        ready.push(() => listener.call(target, new Event(type)));
        return;
      }

      undo.push(() => target.removeEventListener(type, listener, options));
      add(type, listener, options);
    };
  }
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"]) {
    const real = page[name].bind(page);
    page[name] = (callback: Function, ...rest: unknown[]) => {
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
        const isHandler = name.startsWith("on") && typeof page[name] === "function";
        if (isHandler) {
          page[name] = null;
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

      page.onload?.(new Event("load"));
    }
  };
}
