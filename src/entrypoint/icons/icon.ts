// The one icon model of the entrypoints that draw an icon: the gutter and the title bar take the same shapes, and
// `#runtime/shared/icons/` turns each into what VS Code draws (a `Uri`, a `ThemeIcon` or label text)

/** A character of a font, drawn as the icon. */
export interface GlyphIcon {
  /** The installed font that holds the character; an image cannot load a font file, so it must be installed. */
  fontFamily: string;
  /** The character's code point, such as `0xea60`. */
  codePoint: number;
  fontWeight?: number | "bold" | "normal";
  /** A CSS colour; the editor's text colour when not given. */
  color?: string;
  /** The size in pixels; 14 when not given. */
  size?: number;
}

/**
 * An icon. A string is a codicon as `$(name)` (`$(name~spin)` spins where VS Code allows it), else a path from the
 * extension's folder or an absolute one. The objects are an image (`svg` markup, a `png` path, a `dataUri`), a
 * `codicon` with a theme colour, short `text`, or a font `glyph`.
 *
 * @example
 * const bug: Icon = "$(bug)";
 * const dot: Icon = { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>' };
 * const tag: Icon = { text: "TODO", color: "#e5c07b" };
 */
export type Icon =
  | string
  | { svg: string }
  | { png: string }
  | { dataUri: string }
  | {
      codicon: string;
      color?: string;
    }
  | {
      text: string;
      color?: string;
      background?: string;
    }
  | { glyph: GlyphIcon };
