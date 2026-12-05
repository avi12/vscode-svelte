// `chrome.tabs` over the editor tabs of this window
import * as z from "zod";

import { WINDOW_ID, WINDOW_ID_CURRENT } from "#web/chrome/shell/windows.ts";
import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost, HostTab, TabChanges } from "#web/core/host.ts";
import type { KeptState } from "#web/core/kept.ts";
import { parseOrThrow } from "#web/core/parse.ts";

const queryInfo = z.strictObject({
  active: z.boolean().optional(),
  pinned: z.boolean().optional(),
  currentWindow: z.boolean().optional(),
  lastFocusedWindow: z.boolean().optional(),
  windowId: z.number().optional(),
  groupId: z.number().optional(),
  index: z.number().optional(),
  title: z.string().optional(),
  url: z.union([z.string(), z.array(z.string())]).optional()
});

/** The schemes no tab opens: a web page would leave the window, and the others run code. */
const REFUSED_SCHEMES = new Set(["http:", "https:", "command:", "javascript:", "data:"]);

/** Whether `text` matches `pattern`, where `*` is any run of characters. */
function isMatch({ pattern, text }: { pattern: string; text: string }) {
  const source = pattern
    .split("*")
    .map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`).test(text);
}

/** What `createTabs` needs. */
export interface TabsParts {
  disposal: Disposal;
  host: Pick<EditorHost, "tabs" | "onDidChangeTabs" | "openResource" | "closeTabs">;
  ids: KeptState["tabIds"];
}

/** `chrome.tabs` for one generation. */
export function createTabs({ disposal, host, ids }: TabsParts) {
  function idOf(key: object) {
    const known = ids.ids.get(key);
    if (known !== undefined) {
      return known;
    }

    const id = ids.next++;
    ids.ids.set(key, id);
    return id;
  }

  /** Chrome's `Tab`. Each editor group has its own active tab; the one the user is in is also `highlighted`. */
  function describe({ key, label, url, isActive, isPinned, isGroupActive, groupId, index }: HostTab) {
    return {
      id: idOf(key),
      windowId: WINDOW_ID,
      groupId,
      index,
      title: label,
      url,
      active: isActive,
      highlighted: isActive && isGroupActive,
      pinned: isPinned
    };
  }

  type Tab = ReturnType<typeof describe>;

  function find(tabId: number) {
    const tab = host.tabs().find(({ key }) => idOf(key) === tabId);
    if (tab === undefined) {
      throw new Error(`No tab with id: ${tabId}.`);
    }

    return tab;
  }

  /** An event of what `relay` makes of each change of VS Code's. */
  function changes<Args extends unknown[]>(relay: (change: TabChanges, emit: (...args: Args) => void) => void) {
    return new ChromeEvent<Args>({
      disposal,
      source(emit) {
        const subscription = host.onDidChangeTabs(change => relay(change, emit));
        return () => {
          subscription.dispose();
        };
      }
    });
  }

  // Ids are given while a tab is open, so a closed one keeps the id it had
  for (const { key } of host.tabs()) {
    idOf(key);
  }

  return {
    async query(info: z.input<typeof queryInfo>) {
      const wanted = parseOrThrow({
        schema: queryInfo,
        input: info
      });
      const { active, pinned, groupId, index, title, url, windowId } = wanted;
      const isThisWindow =
        wanted.currentWindow !== false &&
        wanted.lastFocusedWindow !== false &&
        (windowId === undefined || windowId === WINDOW_ID || windowId === WINDOW_ID_CURRENT);
      const patterns = url === undefined ? undefined : [url].flat();
      function isWanted(tab: Tab) {
        return (
          // The active tab of Chrome's window is the one of the group the user is in
          (active === undefined || tab.highlighted === active) &&
          (pinned === undefined || tab.pinned === pinned) &&
          (groupId === undefined || tab.groupId === groupId) &&
          (index === undefined || tab.index === index) &&
          (title === undefined ||
            isMatch({
              pattern: title,
              text: tab.title
            })) &&
          (patterns === undefined ||
            patterns.some(pattern =>
              isMatch({
                pattern,
                text: tab.url ?? ""
              })
            ))
        );
      }

      return isThisWindow ? host.tabs().map(describe).filter(isWanted) : [];
    },
    async get(tabId: number) {
      return describe(find(tabId));
    },
    /** Opens a resource, such as a `file:` or `untitled:` URI, in the editor, and answers its tab. */
    async create({ url }: { url: string }) {
      const protocol = URL.parse(url)?.protocol;
      if (protocol === undefined || REFUSED_SCHEMES.has(protocol)) {
        throw new Error(`The editor cannot open ${url} in a tab`);
      }

      await host.openResource(url);
      const opened = host.tabs().find(tab => tab.isActive && tab.isGroupActive);
      return opened && describe(opened);
    },
    async remove(tabIds: number | number[]) {
      await host.closeTabs([tabIds].flat().map(tabId => find(tabId).key));
    },
    onCreated: changes<[tab: Tab]>((change, emit) => {
      for (const tab of change.opened) {
        emit(describe(tab));
      }
    }),
    onRemoved: changes<
      [
        tabId: number,
        info: {
          windowId: number;
          isWindowClosing: boolean;
        }
      ]
    >((change, emit) => {
      for (const { key } of change.closed) {
        emit(idOf(key), {
          windowId: WINDOW_ID,
          isWindowClosing: false
        });
      }
    }),
    /** The second argument holds the properties that can change, with their values now. */
    onUpdated: changes<[tabId: number, changeInfo: Partial<Tab>, tab: Tab]>((change, emit) => {
      for (const changed of change.changed) {
        const tab = describe(changed);
        emit(
          tab.id,
          {
            title: tab.title,
            pinned: tab.pinned
          },
          tab
        );
      }
    }),
    onActivated: changes<
      [
        info: {
          tabId: number;
          windowId: number;
        }
      ]
    >((change, emit) => {
      for (const tab of [...change.opened, ...change.changed]) {
        if (tab.isActive && tab.isGroupActive) {
          emit({
            tabId: idOf(tab.key),
            windowId: WINDOW_ID
          });
        }
      }
    })
  };
}
