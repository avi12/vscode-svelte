import { folder } from "#matrix/cases/context.ts";
// What the web cases work with: the extension's folder, the window, and the loader's log
import { element } from "#matrix/cases/reads.ts";
import type { DevTools } from "#matrix/lib/cdp.ts";
import { until } from "#matrix/lib/wait.ts";

const STATUS_BAR = `[...document.querySelectorAll(".statusbar-item")].map(item => item.textContent).join("|")`;
const WORKER = /worker:(\w+)/u;

/** What the web cases work with. */
interface WebContext {
  extension: ReturnType<typeof folder>;
  tools: DevTools;
  /** What the loader wrote to its output channel. */
  log: () => Promise<string>;
}

export interface WebCase {
  change: string;
  run(web: WebContext): Promise<void>;
}

export function webContext({ root, tools, log }: { root: string } & Pick<WebContext, "tools" | "log">) {
  return {
    extension: folder(root),
    tools,
    log
  } satisfies WebContext;
}

export function status({ tools, expected, isShown = true }: { tools: DevTools; expected: string; isShown?: boolean }) {
  return until({
    read: () => tools.workbench(STATUS_BAR),
    isMet: seen => String(seen).includes(expected) === isShown
  });
}

/** What no change may disturb: the web worker, and the window. */
export async function webSurvivors({ tools }: WebContext) {
  await tools.workbench("window.matrixMark ??= Math.random()");
  const mark = await tools.workbench("window.matrixMark");
  const shown = await status({
    tools,
    expected: "worker:"
  });
  return `worker ${WORKER.exec(String(shown))?.[1]}, window ${mark}`;
}

/** Waits until the extension shows its first version, in the status bar and the page. */
export async function webStarted({ tools }: WebContext) {
  await status({
    tools,
    expected: "entry-v1 label-v1"
  });
  await until({
    read: () => tools.webviews(element("title")),
    isMet: seen => JSON.stringify(seen).includes("page-v1")
  });
}
