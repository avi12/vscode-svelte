import { EventEmitter } from "vscode";
import type { Event, Memento } from "vscode";
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

/** Where the bookmarks are kept: the workspace state outlives a host swap and a window reload alike. */
const BOOKMARKS_KEY = "bookmarks";

const bookmarkSchema = zod.readonly(
  zod.object({
    /** The document's URI, as a string. */
    uri: zod.string(),
    /** Zero-based. */
    line: zod.int(),
    /** The line's text when it was bookmarked. */
    text: zod.string()
  })
);

/** A bookmarked line. */
export type Bookmark = zod.infer<typeof bookmarkSchema>;

/** Guards what the workspace state holds: an earlier run stored it, so it is untyped data. */
const isBookmarkList = createGuard(zod.array(bookmarkSchema));

/** The bookmarks of the workspace, oldest first. */
export interface Bookmarks {
  readonly all: readonly Bookmark[];
  readonly onDidChange: Event<void>;
  /** Removes the line's bookmark, or adds one. */
  toggle(bookmark: Bookmark): void;
  remove(bookmark: Bookmark): void;
  clear(): void;
  dispose(): void;
}

export function createBookmarks(state: Memento) {
  const changed = new EventEmitter<void>();

  function read() {
    const stored: unknown = state.get(BOOKMARKS_KEY);
    return isBookmarkList(stored) ? stored : [];
  }

  function write(bookmarks: readonly Bookmark[]) {
    // The memento answers with the new value at once; only its persisting is asynchronous
    void state.update(BOOKMARKS_KEY, bookmarks);
    changed.fire();
  }

  /** Every bookmark but the one on `bookmark`'s line. */
  function without({ uri, line }: Bookmark) {
    return read().filter(other => other.uri !== uri || other.line !== line);
  }

  return {
    get all() {
      return read();
    },
    onDidChange: changed.event,
    toggle(bookmark) {
      const others = without(bookmark);
      write(others.length === read().length ? [...others, bookmark] : others);
    },
    remove: bookmark => write(without(bookmark)),
    clear: () => write([]),
    dispose: () => changed.dispose()
  } satisfies Bookmarks;
}
