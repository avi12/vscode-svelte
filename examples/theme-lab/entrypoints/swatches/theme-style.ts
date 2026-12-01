import { createSubscriber } from "svelte/reactivity";

/** The body attribute VS Code sets to the color theme's name. */
const THEME_NAME_ATTRIBUTE = "data-vscode-theme-name";

/**
 * The color theme as VS Code applies it to the webview: on every theme change it rewrites the root element's
 * `--vscode-*` variables and the body's theme attributes. Reading a member in a template or an effect re-reads it on
 * the next change.
 */
export class ThemeStyle {
  private readonly subscribe = createSubscriber(update => {
    const observer = new MutationObserver(() => update());
    observer.observe(document.documentElement, { attributeFilter: ["style"] });
    observer.observe(document.body, { attributeFilter: [THEME_NAME_ATTRIBUTE] });
    return () => observer.disconnect();
  });

  /** The color theme's name, such as "Theme Lab Dark". */
  get name() {
    this.subscribe();
    return document.body.getAttribute(THEME_NAME_ATTRIBUTE) ?? "";
  }

  /** The value of a `--vscode-*` variable; empty when the theme leaves it unset. */
  colorOf(variable: string) {
    this.subscribe();
    return getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  }
}
