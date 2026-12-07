// The last repository received, and who wants to know when it changes
import type { Repository } from "./protocol.ts";

const listeners = new Set<(repository: Repository) => void>();
let latest: Repository | undefined;

/** The last repository received, if any. */
export function latestRepository() {
  return latest;
}

/** Keeps `repository` and tells the listeners. */
export function publish(repository: Repository) {
  latest = repository;
  for (const listener of listeners) {
    listener(repository);
  }
}

/** Calls `listener` at every new repository, until disposed. */
export function onRepository(listener: (repository: Repository) => void) {
  listeners.add(listener);
  return {
    dispose() {
      listeners.delete(listener);
    }
  };
}
