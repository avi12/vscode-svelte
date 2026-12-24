import type { Source } from "#es/shared/iteration.ts";
import { advance, closeAll } from "#es/shared/iteration.ts";

/** What ends the rows, as the author names it. */
export const ZipMode = {
  /** The first source that ends. */
  SHORTEST: "shortest",
  /** The last one; padding stands in for the others. */
  LONGEST: "longest",
  /** All of them at once; anything else is an error. */
  STRICT: "strict"
} as const;

/** One of {@link ZipMode}. */
export type ZipMode = (typeof ZipMode)[keyof typeof ZipMode];

/** What {@link rowsOf} goes over. */
export interface Zipped {
  sources: Source[];
  mode: ZipMode;
  /** For each source what stands in for its values once it has ended. */
  padding: unknown[];
  /** Makes the result that one row is given out as. */
  finish(row: unknown[]): unknown;
}

/** The sources, and those of them that have not ended. */
interface Progress {
  sources: Source[];
  open: Set<Source>;
}

/** One step of a source. If it fails, that source is open no more, and the others are closed. */
function stepping<Result>({ source, open, step }: { source: Source; open: Set<Source>; step(): Result }) {
  try {
    return step();
  } catch (error) {
    open.delete(source);
    closeAll({
      sources: open,
      failure: {
        error
      }
    });
    throw error;
  }
}

/** The next value of a source, or `undefined` when it has ended. */
function take({ source, open }: { source: Source; open: Set<Source> }) {
  return stepping({
    source,
    open,
    step() {
      const { result, isDone } = advance(source);
      return isDone ? undefined : { value: result.value };
    }
  });
}

function refuseLengths(open: Set<Source>) {
  closeAll({
    sources: open,
    failure: {
      error: new TypeError("The iterables have different lengths")
    }
  });
}

/** The first source has ended: all others must end at the same step. */
function requireEnds({ sources: [, ...others], open }: Progress) {
  for (const source of others) {
    const isDone = stepping({
      source,
      open,
      step: () => advance(source).isDone
    });
    if (!isDone) {
      refuseLengths(open);
    }

    open.delete(source);
  }
}

/** One value of every source, or `undefined` when the rows are over. */
function nextRow({ sources, open, mode, padding }: Omit<Zipped, "finish"> & Progress) {
  const row: unknown[] = [];
  for (const [i, source] of sources.entries()) {
    const taken = open.has(source)
      ? take({
          source,
          open
        })
      : undefined;
    if (taken === undefined) {
      open.delete(source);
      const isOver =
        open.size === 0 ||
        endsRows({
          sources,
          open,
          mode,
          isFirst: i === 0
        });
      if (isOver) {
        return undefined;
      }
    }

    row.push(taken ? taken.value : padding[i]);
  }

  return row;
}

/** Whether the end of one source ends the rows; if so, the others are dealt with. */
function endsRows({
  sources,
  open,
  mode,
  isFirst
}: Progress & {
  mode: ZipMode;
  isFirst: boolean;
}) {
  switch (mode) {
    case ZipMode.LONGEST:
      return false;
    case ZipMode.SHORTEST:
      closeAll({ sources: open });
      return true;
    default:
      if (isFirst) {
        requireEnds({
          sources,
          open
        });
      } else {
        refuseLengths(open);
      }

      return true;
  }
}

/**
 * The rows of several sources.
 *
 * @yields One row, as `finish` makes it.
 */
export function* rowsOf({ sources, mode, padding, finish }: Zipped) {
  const open = new Set(sources);
  while (open.size > 0) {
    const row = nextRow({
      sources,
      open,
      mode,
      padding
    });
    if (row === undefined) {
      return;
    }

    let isLeft = true;
    try {
      yield finish(row);
      isLeft = false;
    } finally {
      if (isLeft) {
        closeAll({ sources: open });
      }
    }
  }
}
