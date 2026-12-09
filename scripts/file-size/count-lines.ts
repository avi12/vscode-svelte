import { SourceExtension } from "./source-files.ts";

const CFG_TEST_ATTRIBUTE = "#[cfg(test)]";
const LINE_COMMENT = "//";
const BLOCK_COMMENTS = [
  {
    open: "/*",
    close: "*/"
  },
  {
    open: "<!--",
    close: "-->"
  }
] as const;
const Brace = {
  OPEN: "{",
  CLOSE: "}"
} as const;
const STATEMENT_END = ";";

function braceBalance(line: string) {
  let balance = 0;
  for (const character of line) {
    if (character === Brace.OPEN) {
      balance++;
    } else if (character === Brace.CLOSE) {
      balance--;
    }
  }
  return balance;
}

/** The lines of a Rust file without the items under `#[cfg(test)]`. */
function withoutCfgTestItems(lines: string[]) {
  const kept: string[] = [];
  let isSkipping = false;
  let isInsideBody = false;
  let depth = 0;
  for (const line of lines) {
    if (!isSkipping) {
      isSkipping = line.trim() === CFG_TEST_ATTRIBUTE;
      isInsideBody = false;
      depth = 0;

      if (!isSkipping) {
        kept.push(line);
      }

      continue;
    }

    depth += braceBalance(line);
    isInsideBody ||= line.includes(Brace.OPEN);

    const isItemEnd = isInsideBody ? depth <= 0 : line.trimEnd().endsWith(STATEMENT_END);
    isSkipping = !isItemEnd;
  }
  return kept;
}

function isBlankOrLineComment({ line, isCss }: { line: string; isCss: boolean }) {
  return line === "" || (!isCss && line.startsWith(LINE_COMMENT));
}

/** The closer a line that opens a block comment still waits for, if the comment goes on. */
function pendingCloser({ line, comment }: { line: string; comment: (typeof BLOCK_COMMENTS)[number] }) {
  const { open, close } = comment;
  const isClosed = line.endsWith(close) && line.length >= open.length + close.length;
  return isClosed ? undefined : close;
}

/** Counts the lines that are neither blank nor only a comment. */
export function countCodeLines({ path, text }: { path: string; text: string }) {
  const allLines = text.split(/\r?\n/);
  const lines = path.endsWith(SourceExtension.RUST) ? withoutCfgTestItems(allLines) : allLines;
  const isCss = path.endsWith(SourceExtension.CSS);
  let count = 0;
  let closer: string | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (closer) {
      closer = line.includes(closer) ? undefined : closer;
      continue;
    }

    const comment = BLOCK_COMMENTS.find(({ open }) => line.startsWith(open));
    if (comment) {
      closer = pendingCloser({
        line,
        comment
      });
      continue;
    }

    const isSilent = isBlankOrLineComment({
      line,
      isCss
    });
    if (!isSilent) {
      count++;
    }
  }
  return count;
}
