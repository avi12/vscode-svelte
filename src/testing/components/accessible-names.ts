// Finds the controls of rendered markup that assistive technology would find without a name

const VOID_ELEMENTS = new Set(["input", "br", "hr", "img", "meta", "link"]);
const NAMED_ROLES = new Set(["tab", "menuitem", "menuitemradio", "progressbar", "radiogroup", "tablist", "menu"]);
const NATIVE_CONTROLS = new Set(["button", "select", "textarea", "input"]);
const NAMED_BY_LABEL = new Set(["input", "select", "textarea"]);
const ATTRIBUTE = /([\w:-]+)(?:="([^"]*)")?/gu;

interface Node {
  tag: string;
  attributes: Map<string, string>;
  children: (Node | string)[];
  parent: Node | undefined;
}

function parse(html: string) {
  const root: Node = {
    tag: "#root",
    attributes: new Map(),
    children: [],
    parent: undefined
  };
  let current = root;
  for (const [, closing, tag = "", attributes = "", selfClosing, text] of html.matchAll(
    /<(\/?)([a-z][\w-]*)([^>]*?)(\/?)>|([^<]+)/gu
  )) {
    const isText = text !== undefined;
    if (isText) {
      current.children.push(text);
      continue;
    }

    const isClosing = closing !== "";
    if (isClosing) {
      current = current.parent ?? root;
      continue;
    }

    const node: Node = {
      tag,
      attributes: new Map([...attributes.matchAll(ATTRIBUTE)].map(([, name = "", value = ""]) => [name, value])),
      children: [],
      parent: current
    };
    current.children.push(node);

    const isOpen = !selfClosing && !VOID_ELEMENTS.has(tag);
    if (isOpen) {
      current = node;
    }
  }
  return root;
}

function descendants(node: Node) {
  const found: Node[] = [];
  const pending = [node];
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const child of next.children) {
      if (typeof child !== "string") {
        found.push(child);
        pending.push(child);
      }
    }
  }
  return found;
}

function textOf(node: Node) {
  let text = "";
  const pending: (Node | string)[] = [node];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const isHidden = typeof next !== "string" && next.attributes.get("aria-hidden") === "true";
    if (typeof next === "string") {
      text = next + text;
    } else if (!isHidden) {
      pending.push(...next.children);
    }
  }
  return text;
}

function isControl(node: Node) {
  const role = node.attributes.get("role") ?? "";
  const isHiddenInput = node.tag === "input" && node.attributes.get("type") === "hidden";
  const isLink = node.tag === "a" && node.attributes.has("href");
  return !isHiddenInput && (NATIVE_CONTROLS.has(node.tag) || isLink || NAMED_ROLES.has(role));
}

function isInsideLabel(node: Node) {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.tag === "label" && textOf(ancestor).trim() !== "") {
      return true;
    }
  }
  return false;
}

function hasName({ node, root }: { node: Node; root: Node }) {
  const { attributes } = node;
  const hasAttributeName = ["aria-label", "title"].some(name => attributes.get(name)?.trim());
  const isNamedByAttribute = hasAttributeName || attributes.has("aria-labelledby");
  if (isNamedByAttribute) {
    return true;
  }

  const id = attributes.get("id");
  const hasLabelFor = descendants(root).some(
    other => other.tag === "label" && id !== undefined && other.attributes.get("for") === id && textOf(other).trim()
  );
  const hasOwnText = !NAMED_BY_LABEL.has(node.tag) && textOf(node).trim() !== "";
  return hasLabelFor || isInsideLabel(node) || hasOwnText;
}

/** The opening tag of every control, link, tab, menu item and progress indicator in `html` that has no accessible name. */
export function findUnnamedControls(html: string) {
  const root = parse(html);
  return descendants(root)
    .filter(node => {
      const isUnnamed = !hasName({
        node,
        root
      });
      return isControl(node) && isUnnamed;
    })
    .map(({ tag, attributes }) => `<${tag} ${[...attributes].map(([name, value]) => `${name}="${value}"`).join(" ")}>`);
}
