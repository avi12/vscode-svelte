// The entrypoint that offers "Surround with <Component>" for a selection: a code action of kind
// `refactor.rewrite.surround`, which VS Code shows in the lightbulb and the Refactor menu
import type { ExtensionContext, Range, TextDocument } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { type FileTargets, selectorEntry } from "#entrypoint/targets.ts";

/** One component a selection can be surrounded with: its name, or the name with attributes and a title. */
export type SurroundComponent =
  | string
  | {
      /** The tag name, such as `Card`. */
      name: string;
      /** Written inside the opening tag, such as `variant="outlined"`. */
      attributes?: string;
      /** The action's title; `Surround with <name>` when not given. */
      label?: string;
      /** The module to import the component from; the action also adds the import to the file's `<script>`. */
      importFrom?: string;
      /** `true` when the module's default export is the component; a named import when not. */
      isDefaultImport?: boolean;
    };

/** The import a component needs in the file: its name from a module, as a named or the default import. */
export interface SurroundImport {
  /** The identifier the markup uses. */
  name: string;
  /** The module specifier, such as `winui-svelte/components`. */
  from: string;
  /** `true` for `import Name from "from"`; a named import `import { Name } from "from"` when not. */
  isDefault?: boolean | undefined;
}

/** Text to put in at a character offset of the document. */
export interface SurroundInsert {
  /** The character offset in the document's text. */
  offset: number;
  /** What to put in there. */
  text: string;
}

/** What `components` is asked about. */
export interface SurroundFind {
  /** The extension's context. */
  context: ExtensionContext;
  /** The selection to surround; never empty. */
  range: Range;
}

/** What to offer around a selection. */
export interface SurroundRegistration extends FileTargets {
  /** The components valid at the selection: the ones completion of `<` offers there. */
  components(
    document: TextDocument,
    found: SurroundFind
  ): readonly SurroundComponent[] | Promise<readonly SurroundComponent[]>;
  /**
   * Where and what to insert to import a component with `importFrom`, for an extension that reads the file with a
   * real parser (the framework's own insert is textual). Return `undefined` when the name is already imported. The
   * framework's insert after the instance `<script>` is used when this is not given.
   *
   * @example
   * insertImport: (document, spec) => importInsertOf(document.getText(), spec)
   */
  insertImport?(document: TextDocument, spec: SurroundImport): SurroundInsert | undefined;
}

/**
 * An entrypoint that offers "Surround with <Component>" for the selection, as `<Card>selection</Card>`; the tags go on
 * their own lines when the selection spans lines.
 *
 * @example
 * export default defineSurround({
 *   components: document => componentsOf(document)
 * });
 */
export function defineSurround({ filePatterns, languages, ...registration }: SurroundRegistration) {
  return {
    ...registration,
    ...selectorEntry({
      filePatterns,
      languages
    }),
    kind: EntrypointKind.SURROUND
  } as const;
}
