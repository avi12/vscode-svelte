// The files a piece of code read through a helper that names them, such as a video's thumbnail: a preview records what
// it was made of without listing it. Kept on the global object, so the extension's bundle and the loader share it
import { AsyncLocalStorage } from "node:async_hooks";

import { processWide } from "./process-wide.ts";

const STORE_KEY = Symbol.for("vscode-svelte.fileReads");

function isStore(value: unknown): value is AsyncLocalStorage<Set<string>> {
  return value instanceof AsyncLocalStorage;
}

function store() {
  return processWide({
    key: STORE_KEY,
    is: isStore,
    create: () => new AsyncLocalStorage<Set<string>>()
  });
}

/** Says that the code running now read `file`; heard only inside `recordFileReads`. */
export function noteFileRead(file: string) {
  store().getStore()?.add(file);
}

/**
 * Runs `run` and answers its result with the files it, and what it awaited, named through `noteFileRead`.
 *
 * @example
 * const { result, files } = await recordFileReads(() => find(document));
 */
export async function recordFileReads<Result>(run: () => Promise<Result> | Result) {
  const files = new Set<string>();
  const result = await store().run(files, run);
  return {
    result,
    files
  };
}
