// The theme files: of the fixture's own contributions, and of the theme-only extension, which has no code
import { FIXTURE } from "./ids.ts";
import { svg } from "./page.ts";

export function colorTheme(background: string) {
  return `${JSON.stringify({
    name: "Hot",
    type: "dark",
    include: "./base.json",
    colors: {
      "editor.background": background
    }
  })}\n`;
}

export const themeManifest = {
  publisher: FIXTURE.PUBLISHER,
  name: FIXTURE.THEME_NAME,
  displayName: "Hot theme fixture",
  version: FIXTURE.VERSION,
  engines: {
    vscode: "^1.105.0"
  },
  contributes: {
    themes: [
      {
        label: "Hot Theme",
        uiTheme: "vs-dark",
        path: "./themes/color.json"
      }
    ],
    iconThemes: [
      {
        id: "hot-icons",
        label: "Hot Icons",
        path: "./themes/icons.json"
      }
    ],
    productIconThemes: [
      {
        id: "hot-product",
        label: "Hot Product",
        path: "./themes/product.json"
      }
    ]
  }
};

/** The theme extension's files; the product theme's font is copied from VS Code's. */
export const themeFiles: Record<string, string> = {
  "themes/base.json": `{ "colors": { "activityBar.background": "#102030" } }\n`,
  "themes/color.json": colorTheme("#110000"),
  "themes/icons.json": `${JSON.stringify({
    iconDefinitions: {
      file: {
        iconPath: "./file.svg"
      }
    },
    file: "file"
  })}\n`,
  "themes/file.svg": svg("red"),
  "themes/product.json": `${JSON.stringify({
    fonts: [
      {
        id: "hot",
        weight: "normal",
        style: "normal",
        src: [
          {
            path: "./font.ttf",
            format: "truetype"
          }
        ]
      }
    ],
    iconDefinitions: {
      add: {
        fontCharacter: "A1"
      }
    }
  })}\n`
};

/** The files the fixture's other contributions name. */
export const assetFiles: Record<string, string> = {
  "assets/box.svg": svg("white"),
  "assets/grammar.json": `${JSON.stringify({
    scopeName: "source.hot",
    patterns: [
      {
        match: "word",
        name: "comment.hot"
      }
    ]
  })}\n`,
  "assets/snippets.json": `{ "hot": { "prefix": "snippet-v1", "body": "x" } }\n`,
  "assets/schema.json": `{ "type": "object" }\n`,
  "assets/walk.md": "walk-v1\n",
  "package.nls.json": `{ "greeting.description": "described-v1" }\n`
};
