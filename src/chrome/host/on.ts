import { createChromeI18n } from "#chrome/shared/i18n.ts";
import type { ChromeI18nOptions } from "#chrome/shared/i18n.ts";
// `chrome.*` over any web layer: the web namespaces plus `chrome.i18n`
import type { createWebOn } from "#web/create.ts";

/** `chrome` as an extension host sees it. */
export type HostChrome = ReturnType<typeof createChromeOn>;

/** `chrome.*` over a given host; `createChrome` gives it VS Code, and tests give it a fake. */
export function createChromeOn({
  web,
  i18n
}: {
  web: Pick<ReturnType<typeof createWebOn>, "chrome">;
  i18n: ChromeI18nOptions | undefined;
}) {
  return {
    ...web.chrome,
    i18n: createChromeI18n(i18n)
  };
}
