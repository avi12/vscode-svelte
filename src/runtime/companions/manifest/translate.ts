import { membersOf } from "#runtime/shared/zod/shapes.ts";

// The manifest's `%key%` texts as VS Code would show them: from the translations of the window's language, else of the
// default one

/** A manifest text VS Code translates, which it does only as a whole string. */
const PLACEHOLDER = /^%(.+)%$/u;

/** The messages by locale, the default under `""` */
type Translations = Record<string, Record<string, unknown>>;

/** The messages of `language`, with those of its base language and the default one behind them. */
export function messagesFor({
  translations = {},
  language = ""
}: {
  translations: Translations | undefined;
  language: string | undefined;
}) {
  const locale = language.toLowerCase();
  const [base = ""] = locale.split("-");
  return Object.assign({}, translations[""], translations[base], translations[locale]);
}

/** `value` with every `%key%` translated; one without a message leaves its entry out, so what is there stays. */
export function translate({ value, messages }: { value: unknown; messages: Record<string, unknown> }) {
  if (typeof value === "string") {
    const [, key] = PLACEHOLDER.exec(value) ?? [];
    if (key === undefined) {
      return value;
    }

    const message = messages[key];
    return typeof message === "string" ? message : membersOf(message)["message"];
  }

  if (Array.isArray(value)) {
    const list: unknown[] = [];
    for (const entry of value) {
      list.push(
        translate({
          value: entry,
          messages
        })
      );
    }
    return list;
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  const entries: [string, unknown][] = [];
  for (const [key, entry] of Object.entries(value)) {
    const translated: unknown = translate({
      value: entry,
      messages
    });
    if (translated !== undefined) {
      entries.push([key, translated]);
    }
  }
  return Object.fromEntries(entries);
}
