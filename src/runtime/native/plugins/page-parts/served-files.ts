// The files a stylesheet names, as the pages' server serves them. Vite's own CSS plugin resolves each `url()` as it does
// in a build: from the sheet it stands in, also of an inlined `@import`, and through aliases and tsconfig paths. It
// writes the address of a file on Vite's server, which here is a made-up one, so that it differs from any address the
// author wrote

import path from "node:path";

import { slashed } from "#runtime/native/plugins/compile-parts/module-ids.ts";

/** The origin that Vite's CSS plugin gives the files it resolved. */
export const FILE_ORIGIN = "http://file.vscode-svelte.invalid";
/** The same for the public files, which are at the root of the pages' server. */
const PUBLIC_ORIGIN = "http://public.vscode-svelte.invalid";
/** Ahead of the address of a public file, which Vite leaves as it is written. */
const PUBLIC_ADDRESS = /(?<=(?<![\w-])url\(\s*["']?)(?=\/(?!\/))/giu;
/** Starts the address of a file outside Vite's root. */
const OUTSIDE_ROOT = "/@fs/";
/** Where the pages' server has every file of the project, by its path. */
const SERVED_FILES = "/@file/";
/** An address of {@link FILE_ORIGIN}, in quotes or bare, with the `url(` before it: `image-set()` needs none. */
const ADDRESS = new RegExp(
  `(?<opening>url\\(\\s*)?(?:(?<quote>["'])${FILE_ORIGIN}(?<quoted>(?:\\\\.|(?!\\k<quote>)[^\\\\])*)\\k<quote>|${FILE_ORIGIN}(?<bare>[^)\\s]*))`,
  "gu"
);

/** The file an address of Vite's leads to, with the query or fragment it was asked for by. */
function fileOf({ address, root }: { address: string; root: string }) {
  if (!address.startsWith(OUTSIDE_ROOT)) {
    return path.posix.join(slashed(root), address);
  }

  const file = address.slice(OUTSIDE_ROOT.length);
  return path.win32.isAbsolute(file) ? file : `/${file}`;
}

/** The stylesheet with each file that Vite resolved named by `nameOf`. */
function withFilesNamed({ css, root, nameOf }: { css: string; root: string; nameOf: (file: string) => string }) {
  return css.replace(ADDRESS, (...match) => {
    const { opening, quoted, bare = "" }: Record<string, string | undefined> = match.at(-1);
    const name = nameOf(
      fileOf({
        address: quoted ?? bare,
        root
      })
    );
    return opening === undefined ? `url("${name}")` : `url("${name}"`;
  });
}

/**
 * The stylesheet for the pages' server, which reads a relative `url()` from the folder of the module it asked for.
 */
export function sheetOfServer({ css, root, servedAs }: { css: string; root: string; servedAs: string }) {
  return withFilesNamed({
    css,
    root,
    nameOf: file => slashed(path.relative(path.dirname(servedAs), file))
  });
}

/** The module of a stylesheet's text, whose files are named in full, as the text says not where it is from. */
export function textModule({ css, root }: { css: string; root: string }) {
  const named = withFilesNamed({
    css,
    root,
    nameOf: file => `${FILE_ORIGIN}/${encodeURI(file)}`
  });
  const text = JSON.stringify(named.replace(PUBLIC_ADDRESS, PUBLIC_ORIGIN));
  const folders = [
    [FILE_ORIGIN, SERVED_FILES],
    [PUBLIC_ORIGIN, "/"]
  ] as const;
  const served = folders
    .filter(([origin]) => text.includes(origin))
    .map(([origin, folder]) => `.replaceAll("${origin}/", new URL("${folder}", import.meta.url).href)`);
  return `export default ${text}${served.join("")};`;
}
