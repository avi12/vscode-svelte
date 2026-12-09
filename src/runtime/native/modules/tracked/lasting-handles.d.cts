// For the library's modules in an extension whose `tsconfig.json` does not read JavaScript

/** Keeps the handle over swaps: its maker closes it itself. */
export function keepOverSwaps(handle: object): void;

export function isKeptOverSwaps(handle: unknown): boolean;
