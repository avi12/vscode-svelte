// Keeps what a page's module mounted, so a hot update can take it down before the module runs again, and carries what
// the user typed over to the page that comes up
import { mount as mountComponent, tick, unmount } from "svelte";

const FIELDS = "input, textarea, select";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function isField(element: Element): element is Field {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  );
}

/** The page's fields by what names each across a remount, which builds new elements under new ids. */
function fields() {
  const seen = new Map<string, number>();
  return [...document.querySelectorAll(FIELDS)].filter(isField).map(field => {
    const name = `${field.tagName}|${field.getAttribute("aria-label") ?? field.getAttribute("name") ?? field.type}`;
    const index = seen.get(name) ?? 0;
    seen.set(name, index + 1);
    return {
      key: `${name}|${index}`,
      field
    };
  });
}

function isToggle(field: Field) {
  return field.type === "checkbox" || field.type === "radio";
}

declare global {
  // Outlives a hot update of this module too
  var vscodeSvelteTyped: Map<string, string> | undefined;
}

/** What was typed, by field, waiting for the next mount. */
const typed = (globalThis.vscodeSvelteTyped ??= new Map<string, string>());

function restore() {
  for (const { key, field } of fields()) {
    const value = typed.get(key);
    const isChanged = value !== undefined && value !== field.value;
    if (isChanged) {
      field.value = value;
      // As if typed, so what the page binds to the field follows
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}

/** A `mount` that remembers, and what unmounts all it mounted. */
export function createMounts() {
  const mounted: ReturnType<typeof mountComponent>[] = [];
  function mount(...parts: Parameters<typeof mountComponent>) {
    const instance = mountComponent(...parts);
    mounted.push(instance);
    void tick().then(restore);
    return instance;
  }
  return {
    mount,
    unmountAll() {
      typed.clear();
      for (const { key, field } of fields()) {
        // A file input's value cannot be set, and a toggle's says nothing of its state
        const isKept = field.type !== "file" && !isToggle(field) && field.value !== "";
        if (isKept) {
          typed.set(key, field.value);
        }
      }
      for (const instance of mounted.splice(0)) {
        void unmount(instance);
      }
    }
  };
}
