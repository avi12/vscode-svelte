/** A problem in a file's text: the range of the characters it is about and what is wrong. */
export interface Diagnostic {
  /** Offset of the first character. */
  start: number;
  /** Offset after the last character. */
  end: number;
  message: string;
}
