// One area of `chrome.storage`: Chrome's methods, JSON values, quotas and change records
import * as z from "zod";

import type { StorageBackend } from "#web/core/backend.ts";
import { subscribe } from "#web/core/channel.ts";
import type { Channel } from "#web/core/channel.ts";
import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import { parseOrThrow } from "#web/core/parse.ts";

import type { StorageAreaName, StorageChanges, StorageQuota } from "./types.ts";

const keyList = z.union([z.string(), z.array(z.string())]);
const items = z.record(z.string(), z.unknown());
const keysOrDefaults = z.union([keyList, items]).nullish();

/** What `get` takes. */
export type StorageKeys = z.input<typeof keysOrDefaults>;

/** What JSON keeps of a value, `undefined` when nothing. */
function toJson(value: unknown) {
  const text: string | undefined = JSON.stringify(value);
  const parsed: unknown = text === undefined ? undefined : JSON.parse(text);
  return parsed;
}

const encoder = new TextEncoder();

function byteLength(text: string) {
  return encoder.encode(text).byteLength;
}

function sizeOf([key, value]: readonly [string, unknown]) {
  return byteLength(key) + byteLength(JSON.stringify(value));
}

/** What an area is made of. */
export interface StorageAreaParts {
  disposal: Disposal;
  name: StorageAreaName;
  backend: StorageBackend;
  quota: StorageQuota;
  changed: Channel<[changes: StorageChanges, areaName: StorageAreaName]>;
  publishChanges: (changes: StorageChanges) => void;
}

/** The calls an extension makes of a storage area, as Chrome names them. */
interface ChromeStorageArea {
  get(keys?: unknown, callback?: unknown): unknown;
  getKeys(callback?: unknown): unknown;
  getBytesInUse(keys?: unknown, callback?: unknown): unknown;
  set(items: unknown, callback?: unknown): unknown;
  remove(keys: unknown, callback?: unknown): unknown;
  clear(callback?: unknown): unknown;
}

/** Chrome's `StorageArea`. */
export class StorageArea implements ChromeStorageArea {
  readonly onChanged: ChromeEvent<[changes: StorageChanges]>;
  readonly QUOTA_BYTES: number;
  readonly QUOTA_BYTES_PER_ITEM: number | undefined;
  readonly MAX_ITEMS: number | undefined;
  private readonly parts: StorageAreaParts;

  constructor(parts: StorageAreaParts) {
    this.parts = parts;
    this.QUOTA_BYTES = parts.quota.QUOTA_BYTES;
    this.QUOTA_BYTES_PER_ITEM = parts.quota.QUOTA_BYTES_PER_ITEM;
    this.MAX_ITEMS = parts.quota.MAX_ITEMS;
    this.onChanged = new ChromeEvent({
      disposal: parts.disposal,
      source: emit =>
        subscribe({
          channel: parts.changed,
          listener(changes, areaName) {
            if (areaName === parts.name) {
              emit(changes);
            }
          }
        })
    });
  }

  /** A key, keys, defaults for absent keys, or nothing for everything. */
  async get(keys?: StorageKeys) {
    const request = parseOrThrow({
      schema: keysOrDefaults,
      input: keys
    });
    const { backend } = this.parts;
    const isDefaults = typeof request === "object" && request !== null && !Array.isArray(request);
    const defaults: Record<string, unknown> = isDefaults ? request : {};
    const named = isDefaults ? Object.keys(request) : [request ?? []].flat();
    const names = request === null || request === undefined ? backend.keys() : named;
    return Object.fromEntries(
      names.flatMap(name => {
        const stored = backend.get(String(name));
        const value = stored === undefined ? toJson(defaults[String(name)]) : stored;
        return value === undefined ? [] : [[String(name), structuredClone(value)] as const];
      })
    );
  }

  async getKeys() {
    return [...this.parts.backend.keys()];
  }

  async getBytesInUse(keys?: string | string[] | null) {
    const names = parseOrThrow({
      schema: keyList.nullish(),
      input: keys
    });
    const { backend } = this.parts;
    let total = 0;
    for (const key of [names ?? backend.keys()].flat()) {
      const value = backend.get(key);
      total += value === undefined ? 0 : sizeOf([key, value]);
    }
    return total;
  }

  async set(given: Record<string, unknown>) {
    const entries = Object.entries(
      parseOrThrow({
        schema: items,
        input: given
      })
    ).flatMap(([key, value]) => {
      const json = toJson(value);
      return json === undefined ? [] : [[key, json] as const];
    });
    this.assertWithinQuota(new Map(entries));
    await this.write(entries);
  }

  async remove(keys: string | string[]) {
    const names = parseOrThrow({
      schema: keyList,
      input: keys
    });
    await this.write([names].flat().map(key => [key, undefined] as const));
  }

  async clear() {
    await this.write(this.parts.backend.keys().map(key => [key, undefined] as const));
  }

  private assertWithinQuota(written: Map<string, unknown>) {
    const { backend } = this.parts;
    const next = new Map<string, unknown>([...backend.keys().map(key => [key, backend.get(key)] as const), ...written]);
    const perItem = this.QUOTA_BYTES_PER_ITEM ?? Infinity;
    if ([...written].some(entry => sizeOf(entry) > perItem)) {
      throw new Error("QUOTA_BYTES_PER_ITEM quota exceeded");
    }

    if (next.size > (this.MAX_ITEMS ?? Infinity)) {
      throw new Error("MAX_ITEMS quota exceeded");
    }

    let total = 0;
    for (const entry of next) {
      total += sizeOf(entry);
    }

    if (total > this.QUOTA_BYTES) {
      throw new Error("QUOTA_BYTES quota exceeded");
    }
  }

  private async write(entries: (readonly [string, unknown])[]) {
    const { backend, publishChanges } = this.parts;
    const changes: StorageChanges = {};
    const updates: (PromiseLike<void> | void)[] = [];
    for (const [key, value] of entries) {
      const before = backend.get(key);
      if (JSON.stringify(before) === JSON.stringify(value)) {
        continue;
      }

      changes[key] = {
        ...(before !== undefined && {
          oldValue: before
        }),
        ...(value !== undefined && {
          newValue: value
        })
      };
      updates.push(backend.update(key, value));
    }
    await Promise.all(updates);

    if (Object.keys(changes).length > 0) {
      publishChanges(changes);
    }
  }
}
