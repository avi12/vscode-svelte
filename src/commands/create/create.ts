import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEMPLATE = fileURLToPath(new URL("template", import.meta.url));
const TEMPLATE_SUFFIX = ".tpl";
const NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
/** Files whose dot npm would strip from a package, so the template spells them without it. */
const DOTFILES = new Map([["gitignore", ".gitignore"]]);

/** What a new extension is made of. */
export interface CreateOptions {
  /** The extension's folder name and `name`: lowercase words joined by hyphens. */
  name: string;
  /** The folder the new one is made in. */
  parent: string;
  /** The `vscode-svelte` version the extension depends on. */
  version: string;
}

function capitalized(word: string) {
  return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`;
}

function replacements({ name, version }: Pick<CreateOptions, "name" | "version">) {
  const [first = name, ...rest] = name.split("-");
  return new Map([
    ["__NAME__", name],
    ["__ID__", `${first}${rest.map(capitalized).join("")}`],
    ["__TITLE__", name.split("-").map(capitalized).join(" ")],
    ["__VERSION__", `^${version}`]
  ]);
}

function outputName(file: string) {
  const bare = file.slice(0, -TEMPLATE_SUFFIX.length);
  const { dir, base } = path.parse(bare);
  return path.join(dir, DOTFILES.get(base) ?? base);
}

/**
 * Makes the extension folder `name` in `parent` from the minimal template: a manifest, a command, a webview view with a
 * Svelte page, the TypeScript and Vite configs and `vscode-svelte.config.ts`.
 *
 * @returns The new folder.
 * @throws {Error} When `name` is not lowercase words joined by hyphens, or the folder already exists.
 */
export function createExtension({ name, parent, version }: CreateOptions) {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(`"${name}" is not a name: use lowercase letters and digits, with hyphens between words`);
  }

  const root = path.join(parent, name);
  if (existsSync(root)) {
    throw new Error(`${root} already exists`);
  }

  const values = replacements({
    name,
    version
  });
  for (const file of readdirSync(TEMPLATE, {
    recursive: true,
    encoding: "utf8"
  })) {
    if (!file.endsWith(TEMPLATE_SUFFIX)) {
      continue;
    }

    let text = readFileSync(path.join(TEMPLATE, file), "utf8");
    for (const [placeholder, value] of values) {
      text = text.replaceAll(placeholder, value);
    }

    const target = path.join(root, outputName(file));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }

  return root;
}
