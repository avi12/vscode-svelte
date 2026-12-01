// A page shown between the lines of an editor, through VS Code's proposed `editorInsets` API
// (https://github.com/microsoft/vscode/issues/85682)
import { window } from "vscode";
import type { Event, TextEditor, Uri, Webview, WebviewOptions } from "vscode";

import { pageOptions, showPage } from "./webview.ts";
import type { ShownPage } from "./webview.ts";

/** A webview that takes up lines of an editor; the proposed API's `WebviewEditorInset`. */
export interface PageInset {
  readonly editor: TextEditor;
  readonly line: number;
  readonly height: number;
  readonly webview: Webview;
  readonly onDidDispose: Event<void>;
  dispose(): void;
}

/** The part of `window` the proposal adds, which the published types lack. */
interface InsetWindow {
  createWebviewTextEditorInset(editor: TextEditor, line: number, height: number, options?: WebviewOptions): PageInset;
}

/** Where a page goes in an editor. */
export interface InsetPage<Message> extends Omit<ShownPage<Message>, "webview" | "onDidDispose"> {
  editor: TextEditor;
  /** The zero-based line the page goes below; -1 puts it above the first. */
  line: number;
  /** How many editor lines tall the page is; it cannot change afterwards. */
  height: number;
  extensionUri: Uri;
}

function hasInsets(value: object): value is InsetWindow {
  return "createWebviewTextEditorInset" in value && typeof value.createWebviewTextEditorInset === "function";
}

/**
 * Shows `page` between the lines of `editor`, as {@link showPage} does in a view. Undefined when VS Code does not let
 * this extension use the proposal: it takes `enabledApiProposals: ["editorInsets"]` in the manifest, and the
 * extension's id under `enable-proposed-api` in VS Code's `argv.json`, read when VS Code starts.
 */
export function showPageInset<Message>({ editor, line, height, ...page }: InsetPage<Message>) {
  const api: object = window;
  if (!hasInsets(api)) {
    return undefined;
  }

  let inset: PageInset;
  try {
    inset = api.createWebviewTextEditorInset(editor, line, height, pageOptions(page.extensionUri));
  } catch {
    // VS Code throws for an extension it has not enabled the proposal for
    return undefined;
  }

  const subscription = showPage({
    ...page,
    webview: inset.webview,
    onDidDispose: inset.onDidDispose
  });
  inset.onDidDispose(() => subscription.dispose());
  return inset;
}
