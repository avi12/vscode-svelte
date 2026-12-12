import { defineGutterText } from "vscode-svelte/entrypoint";

// A blame-like column: the length of each line, red past 80 characters
const LONG_LINE = 80;
const COLUMN_WIDTH = 4;

export default defineGutterText({
  selector: {
    language: "markdown"
  },
  width: COLUMN_WIDTH,
  run: document =>
    Array.from({ length: document.lineCount }, (_unused, line) => {
      const { length } = document.lineAt(line).text;
      return {
        line,
        text: String(length),
        color: length > LONG_LINE ? "errorForeground" : "editorLineNumber.foreground",
        tooltip: `${length} characters`
      };
    })
});
