// Takes the open document from one version of a page to the next. Both are read as sources, so what scripts rendered
// into the document is left where it is. It is sent into the page as text: it may use nothing outside itself

import type { trackLifetime } from "./lifetime.ts";

/** Makes what applies a new version of the page to the open document. */
export function createMorph({ nonce, lifetime }: { nonce: string; lifetime: ReturnType<typeof trackLifetime> }) {
  function read(html: string) {
    return new DOMParser().parseFromString(html, "text/html");
  }
  /** The scripts of the page's own. */
  function scriptsOf(source: Document) {
    return [...source.querySelectorAll("script:not([data-vscode-svelte])")].filter(script =>
      /^(?:|module|text\/javascript|application\/javascript)$/u.test(script.getAttribute("type") ?? "")
    );
  }

  function textsOf(scripts: Element[]) {
    return JSON.stringify(scripts.map(script => script.outerHTML.replaceAll(/ nonce="[^"]*"/gu, "")));
  }
  /** The tags of an element's tree. */
  function shapeOf(element: Element) {
    const children = [...element.children].filter(child => child.localName !== "script");
    const shapes: string[] = children.map(child => shapeOf(child));
    return `${element.localName}(${shapes.join()})`;
  }

  function textNodes(element: Element) {
    return [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
  }

  function patchAttributes({ live, before, after }: { live: Element; before: Element; after: Element }) {
    const names = new Set([...before.getAttributeNames(), ...after.getAttributeNames()]);
    for (const name of names) {
      const next = after.getAttribute(name);
      if (before.getAttribute(name) === next) {
        continue;
      }

      if (next === null) {
        live.removeAttribute(name);
      } else {
        live.setAttribute(name, next);
      }
    }
  }

  /** Applies how `after` differs from `before`, of the same shape, to `live`. */
  function patch({ live, before, after }: { live: Element; before: Element; after: Element }) {
    patchAttributes({
      live,
      before,
      after
    });
    const [lives, befores, afters] = [textNodes(live), textNodes(before), textNodes(after)];
    for (const [index, node] of afters.entries()) {
      const target = lives[index];
      const isNewText = befores[index]?.textContent !== node.textContent;
      if (target && isNewText) {
        target.textContent = node.textContent;
      }
    }

    let from = 0;
    for (const [index, child] of [...before.children].entries()) {
      const next = after.children[index];
      const matched = [...live.children].findIndex(
        (found, position) => position >= from && found.localName === child.localName
      );
      const target = live.children[matched];
      const isSkipped = child.localName === "script" || !next || !target;
      if (isSkipped) {
        continue;
      }

      from = matched + 1;
      patch({
        live: target,
        before: child,
        after: next
      });
    }
  }

  /** Swaps the head's elements the source changed; a policy stays, since a document's cannot be taken back. */
  function patchHead({ before, after }: { before: Element; after: Element }) {
    const kept = "script, meta[http-equiv]";
    const old = [...before.children].filter(element => !element.matches(kept));
    const next = [...after.children].filter(element => !element.matches(kept));
    const fresh = next.filter(element => !old.some(found => found.isEqualNode(element)));
    for (const element of old) {
      const isGone = !next.some(found => found.isEqualNode(element));
      const live = isGone ? [...document.head.children].find(found => found.isEqualNode(element)) : undefined;
      live?.remove();
    }

    document.head.append(...fresh.map(element => document.importNode(element, true)));
  }

  /** What the user typed and where they scrolled to. */
  function keepPlace() {
    function fields() {
      return [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")];
    }

    function nameOf(field: Element) {
      return field.id || field.getAttribute("name") || "";
    }
    const values = fields().map(field => ({
      name: nameOf(field),
      value: field.value,
      checked: field.checked,
      isFile: field.type === "file"
    }));
    const [left, top] = [window.scrollX, window.scrollY];
    return () => {
      for (const [index, field] of fields().entries()) {
        const name = nameOf(field);
        const found = name ? values.find(value => value.name === name) : values[index];
        if (found && !found.isFile) {
          field.value = found.value;
          field.checked = found.checked;
        }
      }

      window.scrollTo(left, top);
    };
  }

  /** A script element the open document's policy takes. */
  function createScript(script: Element) {
    const element = document.createElement("script");
    for (const { name, value } of script.attributes) {
      const isOwn = name === "src" || name === "nonce";
      if (!isOwn) {
        element.setAttribute(name, value);
      }
    }

    element.setAttribute("nonce", nonce);
    element.nonce = nonce;
    return element;
  }

  /** The text of a classic script's file; empty if the page may not read it. */
  async function fileText(source: string) {
    try {
      const response = await fetch(source);
      return response.ok ? await response.text() : "";
    } catch {
      return "";
    }
  }

  /** Runs one script of the new source. */
  async function run({ script, generation }: { script: Element; generation: number }) {
    const element = createScript(script);
    const isModule = script.getAttribute("type") === "module";
    const source = script.getAttribute("src");
    const isRead = source !== null && !isModule;
    const text = isRead ? await fileText(source) : (script.textContent ?? "");
    // A classic script that runs again would declare its `const`s twice: a block keeps them to this run
    const isDeclaring = !isModule && /^(?:const|let|class)\s/mu.test(text);
    const isInline = source === null || isDeclaring;
    if (isInline) {
      element.textContent = isDeclaring
        ? `{
${text}
}`
        : text;
      document.body.append(element);
      return;
    }

    const done = new Promise(resolve => {
      element.addEventListener("load", resolve);
      element.addEventListener("error", resolve);
    });
    // A module runs once for each address
    element.src = isModule ? `${source}${source.includes("?") ? "&" : "?"}run=${generation}` : source;
    document.body.append(element);
    await done;
  }

  /** Replaces the body and runs the page's scripts on it, as a new document would, within this one. */
  async function restart({ after, isRunning }: { after: Document; isRunning: boolean }) {
    const generation = lifetime.end();
    const putBack = keepPlace();
    const scripts = scriptsOf(after);
    for (const script of after.querySelectorAll("script")) {
      script.remove();
    }

    const body = document.importNode(after.body, true);
    // VS Code's theme classes and marks
    body.classList.add(...document.body.classList);
    for (const { name, value } of document.body.attributes) {
      const isVsCode = name.startsWith("data-vscode") || name === "role";
      if (isVsCode) {
        body.setAttribute(name, value);
      }
    }

    document.body.replaceWith(body);
    putBack();
    for (const script of isRunning ? scripts : []) {
      await run({
        script,
        generation
      });
    }
    lifetime.loaded();
    putBack();
  }

  return {
    async apply({
      from,
      to,
      scripts: isScripted,
      isToggled
    }: {
      from: string;
      to: string;
      scripts: boolean;
      isToggled: boolean;
    }) {
      const [before, after] = [read(from), read(to)];
      patchHead({
        before: before.head,
        after: after.head
      });
      const isNewShape = shapeOf(before.body) !== shapeOf(after.body);
      const isNewScripts = textsOf(scriptsOf(before)) !== textsOf(scriptsOf(after));
      // New elements have none of the listeners the scripts gave the old ones
      const isRestart = isToggled || isNewShape || (isScripted && isNewScripts);
      if (isRestart) {
        await restart({
          after,
          isRunning: isScripted
        });
        return;
      }

      patch({
        live: document.body,
        before: before.body,
        after: after.body
      });
    }
  };
}
