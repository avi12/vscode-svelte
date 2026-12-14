// Which documents an entrypoint works on, as `filePatterns` and `languages`, and as the `DocumentSelector` VS Code takes
import type { DocumentFilter, DocumentSelector } from "vscode";

/** The documents an entrypoint works on: those of the languages, and those whose path matches a pattern. */
export interface FileTargets {
  /** Glob patterns of the files, such as `"**\/*.json"`. */
  filePatterns?: readonly string[] | undefined;
  /** Language ids, such as `"svelte"`. */
  languages?: readonly string[] | undefined;
}

/** Matches every document. */
export const ALL_DOCUMENTS: DocumentSelector = "**";

/**
 * The document selector of some targets, or `undefined` when there are none.
 *
 * @example
 * selectorOf({ languages: ["css"], filePatterns: ["**\/*.json"] }); // [{ language: "css" }, { pattern: "**\/*.json" }]
 */
export function selectorOf({ filePatterns = [], languages = [] }: FileTargets) {
  const filters: DocumentFilter[] = [
    ...languages.map(language => ({
      language
    })),
    ...filePatterns.map(pattern => ({
      pattern
    }))
  ];
  const selector: DocumentSelector = filters;
  return filters.length === 0 ? undefined : selector;
}

/** The `selector` of some targets as an entrypoint's property, or nothing when there are none. */
export function selectorEntry(targets: FileTargets) {
  const selector = selectorOf(targets);
  return selector === undefined
    ? {}
    : {
        selector
      };
}
