// Puts a line ahead of the code of a finished chunk, with its source map still right
import type { Rolldown } from "vite";

import { LEADING_COMMENTS } from "#shared/vite/comments.ts";

/** What must stay first in a file: the line that names its interpreter, and the directive of strict mode. */
const HEAD = new RegExp(
  String.raw`^(?<hashbang>#!.*\n)?(?:${LEADING_COMMENTS}(?<directive>(?<quote>["'])use strict\k<quote>))?`,
  "u"
);
const INLINE_MAP = /(?<start>\n\/\/# sourceMappingURL=data:application\/json[^,\n]*;base64,)(?<map>[\w+/=]+)\s*$/u;

/** Vite's map of a file as JSON, with each line of the file `lines` further down. */
function movedDown({ map, lines }: { map: string; lines: number }) {
  const parsed: { mappings: string } = JSON.parse(map);
  return JSON.stringify({
    ...parsed,
    mappings: ";".repeat(lines) + parsed.mappings
  });
}

/** What {@link prepend} works on. */
interface Prepended {
  bundle: Rolldown.OutputBundle;
  chunk: Rolldown.OutputChunk;
  /** Statements, each ended by a semicolon. */
  text: string;
}

/** Puts `text` ahead of everything the chunk runs. */
export function prepend({ bundle, chunk, text }: Prepended) {
  const { hashbang = "", directive } = HEAD.exec(chunk.code)?.groups ?? {};
  const lines = text.split("\n").length;
  const strict = directive === undefined ? "" : `${directive};`;
  const code = `${hashbang}${strict}${text}\n${chunk.code.slice(hashbang.length)}`;
  // The comment is there already, with the map in it or with the name of its file
  chunk.code = code.replace(INLINE_MAP, (_whole, start: string, map: string) => {
    const moved = movedDown({
      map: Buffer.from(map, "base64").toString(),
      lines
    });
    return start + Buffer.from(moved).toString("base64");
  });

  if (chunk.map) {
    chunk.map.mappings = ";".repeat(lines) + chunk.map.mappings;
  }

  const file = bundle[chunk.sourcemapFileName ?? ""];
  if (file?.type === "asset") {
    file.source = movedDown({
      map: String(file.source),
      lines
    });
  }
}
