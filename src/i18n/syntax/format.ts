// chrome.i18n's message syntax: `$name$` placeholders, `$1`..`$9` substitutions and `$$` for a dollar sign

/** One message of a `_locales/<locale>/messages.json`. */
export interface MessageEntry {
  message: string;
  /** For the translator; never shown. */
  description?: string | undefined;
  /** Named placeholders: `$name$` in `message` becomes `content`, which may itself hold `$1`..`$9`. */
  placeholders?:
    | Record<
        string,
        {
          content: string;
          example?: string | undefined;
        }
      >
    | undefined;
}

/** A locale's `messages.json`. */
export type Catalog = Record<string, MessageEntry>;

const MAX_SUBSTITUTIONS = 9;
const DOLLAR = "$";
/** `$0` names no substitution. */
const UNUSED_POSITION = "0";
const TOKEN = /\$(\$|\d|[\w@]+\$)/gu;

/** The `$1`..`$9` of `text`, taken from `substitutions`; a missing one is empty. */
function substitute({ text, substitutions }: { text: string; substitutions: readonly string[] }) {
  return text.replaceAll(/\$([1-9])/gu, (_match, digit: string) => substitutions[Number(digit) - 1] ?? "");
}

/**
 * Fills a message in like `chrome.i18n.getMessage`: named placeholders (one the entry does not declare is empty),
 * `$1`..`$9`, and `$$` as `$`; `$0` stays as written.
 * @example formatMessage({ entry: { message: "Hi $1" }, substitutions: ["Avi"] }) // "Hi Avi"
 */
export function formatMessage({
  entry,
  substitutions = []
}: {
  entry: MessageEntry;
  substitutions?: readonly string[];
}) {
  const named = Object.fromEntries(
    Object.entries(entry.placeholders ?? {}).map(([name, { content }]) => [name.toLowerCase(), content])
  );
  return entry.message.replaceAll(TOKEN, (match, body: string) => {
    if (body === DOLLAR) {
      return DOLLAR;
    }

    if (body.length === 1) {
      return body === UNUSED_POSITION ? match : (substitutions[Number(body) - 1] ?? "");
    }

    const content = named[body.slice(0, -1).toLowerCase()];
    return substitute({
      text: content ?? "",
      substitutions
    });
  });
}

/** The substitutions of a call as a list. */
export function toSubstitutions(value: string | readonly string[] | undefined) {
  return value === undefined ? [] : [value].flat();
}

/** Whether a call has more substitutions than `$1`..`$9`: Chrome refuses it, and `getMessage` answers "". */
export function hasTooManySubstitutions(substitutions: readonly string[]) {
  return substitutions.length > MAX_SUBSTITUTIONS;
}
