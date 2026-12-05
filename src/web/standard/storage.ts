// The web's `Storage` (`localStorage`, `sessionStorage`): synchronous, strings only, over the same backends as
// `chrome.storage`
import type { StorageBackend } from "#web/core/backend.ts";

/** What the web's `Storage` offers, which pages and extensions call, not this package. */
interface WebStorage {
  readonly length: number;
  key(i: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

/** The web's `Storage`. */
export class Storage implements WebStorage {
  readonly #backend: StorageBackend;

  constructor(backend: StorageBackend) {
    this.#backend = backend;
  }

  get length() {
    return this.#backend.keys().length;
  }

  key(i: number) {
    return this.#backend.keys()[i] ?? null;
  }

  getItem(key: string) {
    const value = this.#backend.get(String(key));
    return typeof value === "string" ? value : null;
  }

  // The write reaches disk in the background, and is readable at once
  setItem(...[key, value]: [key: string, value: string]) {
    void this.#backend.update(String(key), String(value));
  }

  removeItem(key: string) {
    void this.#backend.update(String(key), undefined);
  }

  clear() {
    for (const key of Array.from(this.#backend.keys())) {
      this.removeItem(key);
    }
  }
}
