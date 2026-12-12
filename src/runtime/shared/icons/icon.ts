// Turns the one icon model (`#entrypoint/icons/icon.ts`) into what VS Code draws: an image `Uri` (gutter, decoration),
// a `ThemeIcon` (a codicon) or label text (`$(name)`). Pure apart from the `vscode` it is handed
import type * as vscodeTypes from "vscode";
import type { Uri } from "vscode";

import type { GlyphIcon, Icon } from "#entrypoint/icons/icon.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

const CODICON = /^\$\(([\w-]+(?:~[\w-]+)?)\)$/u;
const DEFAULT_GLYPH_SIZE = 14;
const TEXT_ICON_SIZE = 16;
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\/)/u;
const XML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;"
};

/** Whether a value is an icon of the model; checks what an extension hands over at run time. */
export const isIcon = lazyGuard(z =>
  z.union([
    z.string(),
    z.object({ svg: z.string() }),
    z.object({ png: z.string() }),
    z.object({ dataUri: z.string() }),
    z.object({
      codicon: z.string(),
      color: z.optional(z.string())
    }),
    z.object({
      text: z.string(),
      color: z.optional(z.string()),
      background: z.optional(z.string())
    }),
    z.object({
      glyph: z.object({
        fontFamily: z.string(),
        codePoint: z.number(),
        fontWeight: z.optional(z.union([z.number(), z.literal("bold"), z.literal("normal")])),
        color: z.optional(z.string()),
        size: z.optional(z.number())
      })
    })
  ])
);

/** The kinds of icon, the closed set the model's shapes fall into. */
export const IconKind = {
  CODICON: "codicon",
  PATH: "path",
  SVG: "svg",
  PNG: "png",
  DATA_URI: "dataUri",
  TEXT: "text",
  GLYPH: "glyph"
} as const;

/** Which kind an icon is. */
export function iconKindOf(icon: Icon) {
  if (codiconOf(icon) !== undefined) {
    return IconKind.CODICON;
  }

  if (typeof icon === "string") {
    return IconKind.PATH;
  }

  const kinds = [IconKind.SVG, IconKind.PNG, IconKind.DATA_URI, IconKind.TEXT, IconKind.GLYPH] as const;
  return kinds.find(kind => kind in icon) ?? IconKind.PATH;
}

/** The codicon name a string or `{ codicon }` icon names, such as `bug` or `sync~spin`. */
export function codiconOf(icon: Icon) {
  if (typeof icon === "string") {
    return CODICON.exec(icon)?.[1];
  }

  return "codicon" in icon ? icon.codicon : undefined;
}

/** One string per distinct icon, to share what is made for it (a decoration type, a `Uri`). */
export function iconKey(icon: Icon) {
  return typeof icon === "string" ? icon : JSON.stringify(icon);
}

function escapeXml(text: string) {
  return text.replaceAll(/[&<>"]/gu, character => XML_ESCAPES[character] ?? character);
}

function svgDataUri(svg: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** An SVG that draws text centred in a square: a `text` icon, or a font glyph. */
export function textSvg({
  text,
  color = "currentColor",
  background,
  size = TEXT_ICON_SIZE,
  font = "sans-serif",
  weight = "normal"
}: {
  text: string;
  color?: string | undefined;
  background?: string | undefined;
  size?: number | undefined;
  font?: string | undefined;
  weight?: GlyphIcon["fontWeight"] | undefined;
}) {
  const half = size / 2;
  const fill = background ? `<rect width="${size}" height="${size}" fill="${escapeXml(background)}"/>` : "";
  const fontSize = text.length > 1 ? half : size * 0.8;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${fill}` +
    `<text x="${half}" y="${half}" dominant-baseline="central" text-anchor="middle" font-size="${fontSize}" ` +
    `font-family="${escapeXml(font)}" font-weight="${weight}" fill="${escapeXml(color)}">${escapeXml(text)}</text></svg>`
  );
}

function fileUri({ vscode, path, extensionUri }: { vscode: typeof vscodeTypes; path: string; extensionUri: Uri }) {
  return ABSOLUTE_PATH.test(path) ? vscode.Uri.file(path) : vscode.Uri.joinPath(extensionUri, path);
}

/**
 * The image of an icon, as a `Uri` a decoration's `gutterIconPath` or a tree item takes; `undefined` for a codicon,
 * which only a `ThemeIcon` draws.
 *
 * @example
 * const uri = iconUri({ vscode, icon: { text: "A" }, extensionUri: context.extensionUri });
 * vscode.window.createTextEditorDecorationType({ gutterIconPath: uri });
 */
export function iconUri({ vscode, icon, extensionUri }: { vscode: typeof vscodeTypes; icon: Icon; extensionUri: Uri }) {
  if (codiconOf(icon) !== undefined) {
    return undefined;
  }

  if (typeof icon === "string") {
    return fileUri({
      vscode,
      path: icon,
      extensionUri
    });
  }

  if ("svg" in icon) {
    return vscode.Uri.parse(svgDataUri(icon.svg));
  }

  if ("png" in icon) {
    return fileUri({
      vscode,
      path: icon.png,
      extensionUri
    });
  }

  if ("dataUri" in icon) {
    return vscode.Uri.parse(icon.dataUri);
  }

  if ("text" in icon) {
    return vscode.Uri.parse(svgDataUri(textSvg(icon)));
  }

  if ("glyph" in icon) {
    const { fontFamily, codePoint, fontWeight, color, size = DEFAULT_GLYPH_SIZE } = icon.glyph;
    const svg = textSvg({
      text: String.fromCodePoint(codePoint),
      color,
      size,
      font: fontFamily,
      weight: fontWeight
    });
    return vscode.Uri.parse(svgDataUri(svg));
  }

  return undefined;
}

/**
 * The codicon of an icon as a `ThemeIcon`, with its theme colour; `undefined` for an image.
 *
 * @example
 * const themeIcon = iconThemeIcon({ vscode, icon: "$(bug)" });
 * if (themeIcon) item.iconPath = themeIcon;
 */
export function iconThemeIcon({ vscode, icon }: { vscode: typeof vscodeTypes; icon: Icon }) {
  const name = codiconOf(icon);
  if (name === undefined) {
    return undefined;
  }

  const color = typeof icon === "object" && "codicon" in icon ? icon.color : undefined;
  return new vscode.ThemeIcon(name, color === undefined ? undefined : new vscode.ThemeColor(color));
}

/**
 * The icon as label text: `$(name)` for a codicon, the text of a `text` icon, else `""` (an image has no text form).
 *
 * @example
 * item.text = `${iconText("$(bug)")} Debug`;
 * iconText({ text: "A" }); // "A"
 */
export function iconText(icon: Icon) {
  const name = codiconOf(icon);
  if (name !== undefined) {
    return `$(${name})`;
  }

  return typeof icon === "object" && "text" in icon ? icon.text : "";
}
