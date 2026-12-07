// A changed policy or option gives a development page a new document, where the pages server's own restore of typed
// fields cannot reach. This script of the shell carries them over, through the webview's session storage

/** Names the shell's element that holds the webview options. */
export const OPTIONS_META = "vscode-svelte-options";

/**
 * Plain JavaScript, inline in the development shell. It records what the user types, and puts it back only into a
 * document whose policy or options differ from those it was typed under. Passwords and files are never recorded.
 */
export const CARRY_SCRIPT = `
(() => {
  const key = "vscode-svelte.typed" + location.search;
  const rules = 'meta[http-equiv="Content-Security-Policy"], meta[name="${OPTIONS_META}"]';
  const stamp = [...document.querySelectorAll(rules)].map(meta => meta.content).join(" ");
  const skipped = ["file", "password", "hidden", "button", "submit", "reset", "image"];
  const fields = () => {
    const seen = new Map();
    return [...document.querySelectorAll("input, textarea, select")]
      .filter(field => !skipped.includes(field.type))
      .map(field => {
        const label = field.getAttribute("aria-label") ?? field.getAttribute("name") ?? field.type;
        const name = field.tagName + "|" + label;
        const index = seen.get(name) ?? 0;
        seen.set(name, index + 1);
        const property = field.type === "checkbox" || field.type === "radio" ? "checked" : "value";
        return { id: name + "|" + index, field, property };
      });
  };
  const write = values => sessionStorage.setItem(key, JSON.stringify({ stamp, values }));
  const record = event => {
    if (event.isTrusted) {
      write(Object.fromEntries(fields().map(({ id, field, property }) => [id, field[property]])));
    }
  };
  addEventListener("input", record, true);
  addEventListener("change", record, true);
  const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
  if (saved === null || saved.stamp === stamp) {
    return;
  }

  write(saved.values);
  const pending = new Map(Object.entries(saved.values));
  const restore = () => {
    for (const { id, field, property } of fields()) {
      const value = pending.get(id);
      if (!pending.delete(id) || field[property] === value) {
        continue;
      }

      field[property] = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (pending.size === 0) {
      observer.disconnect();
    }
  };
  const observer = new MutationObserver(() => setTimeout(restore));
  observer.observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("keydown", () => observer.disconnect(), { once: true, capture: true });
  addEventListener("pointerdown", () => observer.disconnect(), { once: true, capture: true });
})();
`;

/** The policy source that lets the shell run {@link CARRY_SCRIPT}, and no other inline script. */
export const CARRY_SCRIPT_SOURCE = "'sha256-kwWUJ1lqifu97E1gX88qKKwCtJDxMoGVSumnrHQu/kM='";
