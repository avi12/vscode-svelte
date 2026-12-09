// A `mount` that remembers what it mounted, so the module that did can run again in the page as it is
import { mount as mountComponent, unmount } from "svelte";
import { retiring } from "virtual:vscode-svelte/page";

/** A module's `mount`, and what retires all it mounted. */
export function createMounts() {
  const mounted = [];
  function dispose() {
    for (const instance of mounted.splice(0)) {
      void unmount(instance);
    }
  }

  retiring.add(dispose);
  return {
    mount(component, options) {
      const instance = mountComponent(component, options);
      mounted.push(instance);
      return instance;
    },
    dispose() {
      retiring.delete(dispose);
      dispose();
    }
  };
}
