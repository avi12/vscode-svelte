// VS Code fixes a webview view's or custom editor's options when it is registered, and an open webview keeps those it
// was resolved with. So dev registers every type with each option switched on, once, and holds to the code's own "off"
// itself, which lets every one of them change with webviews open: a page the code does not retain is given a new
// document when hidden, the page keeps Ctrl+F from VS Code without the find widget, and a second editor of a document
// that allows one gives way to the first

import type { KeptType } from "#runtime/live/surfaces/surfaces.ts";

type Kept = KeptType<unknown>;

/** What the code registers a webview view or custom editor with, as far as dev reads it. */
interface RegistrationOptions {
  supportsMultipleEditorsPerDocument?: boolean;
  webviewOptions?: {
    enableFindWidget?: boolean;
    retainContextWhenHidden?: boolean;
  };
}

/** What a webview view is registered with, whatever the code asks. */
export function viewOptions() {
  return {
    webviewOptions: {
      retainContextWhenHidden: true
    }
  };
}

/** What a custom editor is registered with, whatever the code asks. */
export function editorOptions() {
  return {
    supportsMultipleEditorsPerDocument: true,
    webviewOptions: {
      enableFindWidget: true,
      retainContextWhenHidden: true
    }
  };
}

/** Notes what the running code registers a webview view with. */
export function wantView({ kept, options }: { kept: Kept; options: RegistrationOptions | undefined }) {
  kept.isDiscarding = !options?.webviewOptions?.retainContextWhenHidden;
}

/** Notes what the running code registers a custom editor with. */
export function wantEditor({ kept, options }: { kept: Kept; options: RegistrationOptions | undefined }) {
  wantView({
    kept,
    options
  });
  kept.isFindOff = !options?.webviewOptions?.enableFindWidget;
  kept.isSingle = !options?.supportsMultipleEditorsPerDocument;
}
