// `navigator.language` and `languages`, from VS Code's display language
import { isString } from "#web/parity/guards.ts";
import { combine, defineGetter } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

/** VS Code's `en`, `zh-cn` as the web writes them (BCP 47: `en`, `zh-CN`); what is no tag stays as it was. */
export function toLanguageTag(language: string) {
  try {
    return Intl.getCanonicalLocales(language)[0] ?? language;
  } catch {
    return language;
  }
}

/** Reads `env.language` once and sets the page's language to it. Differences from the web: one language, not a list. */
export async function installLanguage({ navigator, port }: { navigator: object; port: ParityPort }) {
  const answer = await port.call(ParityMember.LANGUAGE, []);
  if (!isString(answer)) {
    throw new TypeError("The host answered the language with something else");
  }

  const tag = toLanguageTag(answer);
  return combine([
    defineGetter({
      target: navigator,
      key: "language",
      get: () => tag
    }),
    defineGetter({
      target: navigator,
      key: "languages",
      get: () => Object.freeze([tag])
    })
  ]);
}
