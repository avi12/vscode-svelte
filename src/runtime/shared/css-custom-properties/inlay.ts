/** A hint drawn in the text at an offset. */
export interface Inlay {
  /** Offset of the character the hint is drawn before. */
  offset: number;
  text: string;
  /** Shown when the pointer rests on the hint. */
  tooltip?: string;
}
