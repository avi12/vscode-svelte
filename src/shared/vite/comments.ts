/** The source of an expression for one block comment, which ends at the first end that it has. */
export const BLOCK_COMMENT = String.raw`\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/`;
/** The source of one for what may be ahead of the first statement of a file. */
export const LEADING_COMMENTS = String.raw`(?:\s|\/\/[^\n]*\n|${BLOCK_COMMENT})*`;
