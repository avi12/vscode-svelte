// `Uint8Array.fromBase64`, and `setFromBase64` and `toBase64` of its instances (ES2026)
import { define } from "#es/shared/define.ts";
import { requireObject, shown } from "#es/shared/values.ts";

import { decode, isLastChunk, LastChunk } from "./base64-decode.ts";
import { Alphabet, encode, isAlphabet } from "./base64-encode.ts";
import { decodedBytes, progressOf, requireBytes, requireMemory, requireText } from "./bytes.ts";

/** The options as the author wrote them. */
interface Base64Options {
  alphabet?: unknown;
  lastChunkHandling?: unknown;
  omitPadding?: unknown;
}

function alphabetOf(options: Base64Options) {
  requireObject(options);
  const { alphabet = Alphabet.BASE64 } = options;
  if (!isAlphabet(alphabet)) {
    throw new TypeError(`${shown(alphabet)} is not an alphabet: it takes "base64" or "base64url"`);
  }

  return alphabet;
}

/** Reads the options in the order the language does. */
function decodingOptions(options: Base64Options) {
  const alphabet = alphabetOf(options);
  const { lastChunkHandling = LastChunk.LOOSE } = options;
  if (!isLastChunk(lastChunkHandling)) {
    throw new TypeError(
      `${shown(lastChunkHandling)} is no handling: it takes "loose", "strict" or "stop-before-partial"`
    );
  }

  return {
    alphabet,
    lastChunk: lastChunkHandling
  };
}

/** Adds them where the engine lacks them. */
export function install() {
  define({
    target: Uint8Array,
    members: {
      fromBase64(text: unknown, options: Base64Options = Object.create(null)) {
        requireText(text);
        const handling = decodingOptions(options);
        return decodedBytes({
          size: text.length,
          decode: bytes =>
            decode({
              ...handling,
              text,
              bytes
            })
        });
      }
    }
  });
  define({
    target: Uint8Array.prototype,
    members: {
      setFromBase64(text: unknown, options: Base64Options = Object.create(null)) {
        requireBytes(this);
        requireText(text);
        const handling = decodingOptions(options);
        requireMemory(this);
        return progressOf(
          decode({
            ...handling,
            text,
            bytes: this
          })
        );
      },
      toBase64(options: Base64Options = Object.create(null)) {
        requireBytes(this);
        const alphabet = alphabetOf(options);
        const isPadded = !options.omitPadding;
        requireMemory(this);
        return encode({
          bytes: this,
          alphabet,
          isPadded
        });
      }
    }
  });
}
