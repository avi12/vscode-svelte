import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

export const FILE_SIZE_LIMIT = 500;

const SizesSchema = z.record(z.string().min(1), z.number().int().positive());
/** Code line counts by repository path. */
export type Sizes = z.infer<typeof SizesSchema>;

export const isSizes = createGuard(SizesSchema);

export const Verdict = {
  FAIL: "fail",
  SHRUNK: "shrunk"
} as const;

type Verdict = (typeof Verdict)[keyof typeof Verdict];

/** A file that broke the ratchet, or that can tighten it. */
interface Finding {
  path: string;
  size: number;
  recorded: number | undefined;
  verdict: Verdict;
}

/** Fails a new file over the limit and a recorded file that grew; reports a recorded file that shrank. */
export function judgeSizes({ sizes, baseline }: { sizes: Sizes; baseline: Sizes }) {
  const failures: Finding[] = Object.entries(sizes)
    .filter(([path, size]) => size > (baseline[path] ?? FILE_SIZE_LIMIT))
    .map(([path, size]) => ({
      path,
      size,
      recorded: baseline[path],
      verdict: Verdict.FAIL
    }));
  const shrunk: Finding[] = Object.entries(baseline)
    .filter(([path, recorded]) => (sizes[path] ?? 0) < recorded)
    .map(([path, recorded]) => ({
      path,
      size: sizes[path] ?? 0,
      recorded,
      verdict: Verdict.SHRUNK
    }));
  return [...failures, ...shrunk];
}

/** The files over the limit. */
export function offendersOf(sizes: Sizes) {
  return Object.fromEntries(Object.entries(sizes).filter(([, size]) => size > FILE_SIZE_LIMIT));
}

/** Lowers recorded sizes and drops files now within the limit; never adds or raises one. */
export function tightenBaseline({ sizes, baseline }: { sizes: Sizes; baseline: Sizes }) {
  return offendersOf(
    Object.fromEntries(Object.entries(baseline).map(([path, recorded]) => [path, Math.min(sizes[path] ?? 0, recorded)]))
  );
}
