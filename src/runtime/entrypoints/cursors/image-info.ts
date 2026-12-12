// What the bytes of a cursor image say of themselves: its kind, size and, for a `.cur`, its hotspot. Typed arrays
// only, since this also runs in the web extension host

/** The image formats a cursor can be. */
export const CursorImageKind = {
  PNG: "png",
  SVG: "svg",
  ICO: "ico",
  CUR: "cur",
  ANI: "ani"
} as const;
/** One of the image formats a cursor can be. */
export type CursorImageKind = (typeof CursorImageKind)[keyof typeof CursorImageKind];

/** What is read from a cursor image. */
export interface CursorImageInfo {
  kind: CursorImageKind;
  width: number;
  height: number;
  /** The hotspot the file itself holds; only a `.cur` has one. */
  hotspot?: {
    x: number;
    y: number;
  };
}

const DEFAULT_SIZE = 32;
const ICON_SIZE_ZERO = 256;
const SVG_UNIT = /^\s*(?<size>\d+(?:\.\d+)?)(?:px)?\s*$/u;
const SVG_TAG = /<svg\b[^>]*>/iu;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const ICON_TYPE_OFFSET = 2;
const ICON_ENTRY_OFFSET = 6;
const CUR_TYPE = 2;
const ICO_TYPE = 1;
const ICON_ENTRY_LENGTH = 16;
const ANI_CX_OFFSET = 48;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const PNG_HEADER_LENGTH = 24;
const ICON_HOTSPOT_X_OFFSET = 10;
const ICON_HOTSPOT_Y_OFFSET = 12;
const ANI_CY_OFFSET = 52;
const ANI_MARK = [0x52, 0x49, 0x46, 0x46];

/** The kinds the file extensions name, by lowercase extension without the dot. */
export function cursorKindOf(path: string) {
  const extension = /\.(?<kind>[a-z]+)(?:[?#].*)?$/iu.exec(path)?.groups?.["kind"]?.toLowerCase();
  return Object.values(CursorImageKind).find(kind => kind === extension);
}

/** The MIME type that draws each kind in an `<img>`; none for an `.ani`, which no browser draws. */
export function mimeOf(kind: CursorImageKind) {
  const mimes: Record<CursorImageKind, string | undefined> = {
    png: "image/png",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    cur: "image/x-icon",
    ani: undefined
  };
  return mimes[kind];
}

function svgSize(text: string) {
  const tag = SVG_TAG.exec(text)?.[0] ?? "";
  function attribute(name: string) {
    const written = new RegExp(String.raw`\s${name}="([^"]*)"`, "iu").exec(tag)?.[1] ?? "";
    return Number(SVG_UNIT.exec(written)?.groups?.["size"]);
  }

  const box = /viewBox="\s*[-\d.]+[ ,]+[-\d.]+[ ,]+(?<w>[\d.]+)[ ,]+(?<h>[\d.]+)\s*"/iu.exec(tag)?.groups;
  const width = attribute("width") || Number(box?.["w"]) || DEFAULT_SIZE;
  const height = attribute("height") || Number(box?.["h"]) || DEFAULT_SIZE;
  return {
    width,
    height
  };
}

function hasMark({ bytes, mark }: { bytes: Uint8Array; mark: number[] }) {
  return mark.every((byte, index) => bytes[index] === byte);
}

function pngInfo({ bytes, view }: { bytes: Uint8Array; view: DataView }) {
  const isPng =
    bytes.byteLength >= PNG_HEADER_LENGTH &&
    hasMark({
      bytes,
      mark: PNG_SIGNATURE
    });
  return isPng
    ? {
        kind: CursorImageKind.PNG,
        width: view.getUint32(PNG_WIDTH_OFFSET),
        height: view.getUint32(PNG_HEIGHT_OFFSET)
      }
    : undefined;
}

function aniInfo({ bytes, view }: { bytes: Uint8Array; view: DataView }) {
  const isAni =
    bytes.byteLength >= ANI_CY_OFFSET + 4 &&
    hasMark({
      bytes,
      mark: ANI_MARK
    });
  return isAni
    ? {
        kind: CursorImageKind.ANI,
        width: view.getUint32(ANI_CX_OFFSET, true) || DEFAULT_SIZE,
        height: view.getUint32(ANI_CY_OFFSET, true) || DEFAULT_SIZE
      }
    : undefined;
}

function iconInfo({ kind, bytes, view }: { kind: CursorImageKind; bytes: Uint8Array; view: DataView }) {
  const isIcon =
    bytes.byteLength >= ICON_ENTRY_OFFSET + ICON_ENTRY_LENGTH &&
    view.getUint16(0, true) === 0 &&
    [ICO_TYPE, CUR_TYPE].includes(view.getUint16(ICON_TYPE_OFFSET, true));
  if (!isIcon) {
    return undefined;
  }

  const isCur = view.getUint16(ICON_TYPE_OFFSET, true) === CUR_TYPE;
  return {
    kind,
    width: bytes[ICON_ENTRY_OFFSET] || ICON_SIZE_ZERO,
    height: bytes[ICON_ENTRY_OFFSET + 1] || ICON_SIZE_ZERO,
    ...(isCur && {
      hotspot: {
        x: view.getUint16(ICON_HOTSPOT_X_OFFSET, true),
        y: view.getUint16(ICON_HOTSPOT_Y_OFFSET, true)
      }
    })
  };
}

/**
 * The kind, size and hotspot of an image. The size of an `.ico` or `.cur` is its first entry's (0 means 256); of an
 * `.ani`, its frame's. `undefined` when the bytes are not that kind of image.
 *
 * @example
 * cursorImageInfo({ kind: "png", bytes }); // { kind: "png", width: 32, height: 32 }
 */
export function cursorImageInfo({ kind, bytes }: { kind: CursorImageKind; bytes: Uint8Array }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readers = {
    [CursorImageKind.SVG]: () => ({
      kind,
      ...svgSize(new TextDecoder().decode(bytes))
    }),
    [CursorImageKind.PNG]: () =>
      pngInfo({
        bytes,
        view
      }),
    [CursorImageKind.ANI]: () =>
      aniInfo({
        bytes,
        view
      }),
    [CursorImageKind.ICO]: () =>
      iconInfo({
        kind,
        bytes,
        view
      }),
    [CursorImageKind.CUR]: () =>
      iconInfo({
        kind,
        bytes,
        view
      })
  };
  const info: CursorImageInfo | undefined = readers[kind]();
  return info;
}
