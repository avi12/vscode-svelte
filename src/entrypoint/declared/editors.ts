// What a custom editor or a notebook type says of itself, declared beside its provider: `build` and `dev` write it into
// `contributes.customEditors` or `contributes.notebooks`

/** Whether VS Code opens matching files in it, or only offers to. */
export const EditorPriority = {
  DEFAULT: "default",
  OPTION: "option"
} as const;
/** One of {@link EditorPriority}. */
export type EditorPriority = (typeof EditorPriority)[keyof typeof EditorPriority];

/** The contribution's entry besides the type's name. */
export interface EditorContribution {
  displayName: string;
  selector: readonly { filenamePattern: string }[];
  priority?: EditorPriority;
}
