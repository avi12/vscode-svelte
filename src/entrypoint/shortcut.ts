// A shortcut as the entrypoints write it (`Ctrl+Alt+G`, as `chrome.commands` does) and as `contributes.keybindings` takes it
import type { Keybinding } from "./define.ts";

const STROKE_SEPARATOR = "+";
const CHORD_SEPARATOR = ",";
const MANIFEST_CHORD_SEPARATOR = " ";
const KEYS = new Map([
  ["command", "cmd"],
  ["macctrl", "ctrl"]
]);

function strokeOf(stroke: string) {
  return stroke
    .split(STROKE_SEPARATOR)
    .map(token => {
      const key = token.trim().toLowerCase();
      return KEYS.get(key) ?? key;
    })
    .join(STROKE_SEPARATOR);
}

/**
 * A shortcut in the form of `contributes.keybindings`: lowercase, `Command` as `cmd`, `MacCtrl` as `ctrl` and the strokes
 * of a chord apart by a space. One already in that form comes back as it is.
 *
 * @example
 * manifestKeybinding("Ctrl+K, Ctrl+C"); // "ctrl+k ctrl+c"
 * manifestKeybinding("ctrl+alt+n"); // "ctrl+alt+n"
 */
function manifestShortcut(shortcut: string) {
  return shortcut.split(CHORD_SEPARATOR).map(strokeOf).join(MANIFEST_CHORD_SEPARATOR);
}

/** A shortcut of one platform or all, with its `when`, each key in the form of `contributes.keybindings`. */
export function manifestKeybinding(shortcut: string | Keybinding) {
  if (typeof shortcut === "string") {
    return manifestShortcut(shortcut);
  }

  const { key, mac, linux, win, when } = shortcut;
  return {
    key: manifestShortcut(key),
    ...(mac !== undefined && {
      mac: manifestShortcut(mac)
    }),
    ...(linux !== undefined && {
      linux: manifestShortcut(linux)
    }),
    ...(win !== undefined && {
      win: manifestShortcut(win)
    }),
    ...(when !== undefined && {
      when
    })
  };
}
