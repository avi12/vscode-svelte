/** The keys of a tree view of the ARIA practices, over the rows of a flat tree as `TreeList` draws them. */

const TYPE_AHEAD_MS = 600;

interface Tree {
  list: HTMLElement | undefined;
  searchBox: HTMLInputElement | undefined;
  setExpanded: (change: { label: string; isOpen: boolean }) => void;
  close: () => void;
}

/** Every row of the tree, in order. */
function treeRows(list: HTMLElement | undefined) {
  return [...(list?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
}

/** The chosen row, or else the first. */
export function currentRow(list: HTMLElement | undefined) {
  const all = treeRows(list);
  return all.find(row => row.ariaSelected === "true") ?? all[0];
}

/** Makes `row` the one row the Tab key reaches. */
export function setTabStop({ list, row }: { list: HTMLElement | undefined; row: HTMLElement | undefined }) {
  for (const other of treeRows(list)) {
    other.tabIndex = other === row ? 0 : -1;
  }
}

/** Focuses `row`, if there is one, as the tree's Tab stop. */
export function focusRow({ list, row }: { list: HTMLElement | undefined; row: HTMLElement | undefined }) {
  if (row === undefined) {
    return;
  }

  setTabStop({
    list,
    row
  });
  row.focus();
}

/** Handles a key pressed on a row. Enter and Space are left to the row, which is a button. */
export function createTreeKeys() {
  let typed = "";
  let typedAt = 0;

  /** The next row from `from` whose text starts with what was typed lately. */
  function typeAhead({ key, rows, from }: { key: string; rows: HTMLElement[]; from: number }) {
    const now = Date.now();
    typed = now - typedAt > TYPE_AHEAD_MS ? key.toLowerCase() : typed + key.toLowerCase();
    typedAt = now;
    // A first letter moves on from the row in focus; more letters may keep it
    const start = typed.length === 1 ? from + 1 : from;
    const ordered = [...rows.slice(start), ...rows.slice(0, start)];
    return ordered.find(row => row.dataset["text"]?.toLowerCase().startsWith(typed));
  }

  return function handleKey({ event, tree }: { event: KeyboardEvent; tree: Tree }) {
    const row = event.target;
    if (!(row instanceof HTMLElement)) {
      return;
    }

    const { list, searchBox, setExpanded, close } = tree;
    if (event.key === "Tab") {
      close();
      return;
    }

    const all = treeRows(list);
    const index = all.indexOf(row);
    function moveTo(target: HTMLElement | undefined) {
      focusRow({
        list,
        row: target
      });
    }

    /** Opens a closed group, or moves into an open one. */
    function expand(group: HTMLElement) {
      if (group.ariaExpanded === "true") {
        moveTo(all[index + 1]);
      } else if (group.ariaExpanded === "false") {
        setExpanded({
          label: group.dataset["text"] ?? "",
          isOpen: true
        });
      }
    }

    /** Closes an open group, or goes from a choice to its group. */
    function collapse(from: HTMLElement) {
      if (from.ariaExpanded === "true") {
        setExpanded({
          label: from.dataset["text"] ?? "",
          isOpen: false
        });
        return;
      }

      moveTo(
        all.find(other => other.dataset["group"] !== undefined && other.dataset["group"] === from.dataset["parent"])
      );
    }

    const isRightToLeft = getComputedStyle(row).direction === "rtl";
    const actions = new Map([
      ["ArrowDown", () => moveTo(all[index + 1])],
      ["ArrowUp", () => (index === 0 && searchBox ? searchBox.focus() : moveTo(all[index - 1]))],
      ["Home", () => moveTo(all[0])],
      ["End", () => moveTo(all.at(-1))],
      [isRightToLeft ? "ArrowLeft" : "ArrowRight", () => expand(row)],
      [isRightToLeft ? "ArrowRight" : "ArrowLeft", () => collapse(row)],
      ["Escape", () => close()]
    ]);
    const action = actions.get(event.key);
    if (action) {
      event.preventDefault();
      action();
      return;
    }

    const isTyped = event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!isTyped) {
      return;
    }

    // With a search box, typing goes there: the key lands in what has the focus by then
    if (searchBox) {
      searchBox.focus();
      return;
    }

    event.preventDefault();
    moveTo(
      typeAhead({
        key: event.key,
        rows: all,
        from: index
      })
    );
  };
}
