// What TypeScript 5.9 does not declare yet, in the words of 6.0

import "temporal-polyfill/types/global";

import "./typescript-6.d.ts";

type Base64Alphabet = "base64" | "base64url";

interface Base64DecodingOptions {
  alphabet?: Base64Alphabet | undefined;
  /** Whether a last group of fewer than four characters may lack its padding, must have it, or is left out. */
  lastChunkHandling?: "loose" | "stop-before-partial" | "strict" | undefined;
}

/** How far a text was decoded into an array that may be too small for it. */
interface DecodedText {
  /** The characters that were read. */
  read: number;
  /** The bytes that were written. */
  written: number;
}

declare global {
  interface Map<K, V> {
    /** The value of a key. One that is not in the map is added first, with the default value. */
    getOrInsert(key: K, defaultValue: V): V;
    /** The value of a key. One that is not in the map is added first, with what the callback makes. */
    getOrInsertComputed(key: K, callback: (key: K) => V): V;
  }

  interface WeakMap<K extends WeakKey, V> {
    /** The value of a key. One that is not in the map is added first, with the default value. */
    getOrInsert(key: K, defaultValue: V): V;
    /** The value of a key. One that is not in the map is added first, with what the callback makes. */
    getOrInsertComputed(key: K, callback: (key: K) => V): V;
  }

  interface Uint8Array<TArrayBuffer extends ArrayBufferLike> {
    toBase64(options?: { alphabet?: Base64Alphabet | undefined; omitPadding?: boolean | undefined }): string;
    setFromBase64(string: string, options?: Base64DecodingOptions): DecodedText;
    toHex(): string;
    setFromHex(string: string): DecodedText;
  }

  interface Uint8ArrayConstructor {
    fromBase64(string: string, options?: Base64DecodingOptions): Uint8Array<ArrayBuffer>;
    fromHex(string: string): Uint8Array<ArrayBuffer>;
  }

  interface RegExpConstructor {
    /** Makes a pattern that matches exactly the given text. */
    escape(string: string): string;
  }
}
