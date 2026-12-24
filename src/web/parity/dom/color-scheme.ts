// `matchMedia` for `prefers-color-scheme` and `prefers-contrast`, from VS Code's active color theme
import { isThemeChange } from "#web/parity/guards.ts";
import { combine, defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";
import { ColorThemeKind } from "#webview/window/schema/names.ts";

/** A theme feature with a value the standard has; what any other value answers does not depend on the theme. */
const THEME_FEATURE =
  /\(\s*(?:prefers-color-scheme\s*:\s*(?:light|dark)|prefers-contrast(?:\s*:\s*(?:more|less|custom|no-preference))?)\s*\)/giu;
/** Features that match in every window, and in none: what a theme feature is replaced by. */
const ALWAYS = "(min-width: 0)";
const NEVER = "(max-width: -1px)";
const HIGH_CONTRAST_KINDS = new Set<number>([ColorThemeKind.HighContrast, ColorThemeKind.HighContrastLight]);
const LIGHT_KINDS = new Set<number>([ColorThemeKind.Light, ColorThemeKind.HighContrastLight]);

/** The media features answered from the theme, with the values each takes. */
const MediaFeature = {
  SCHEME: "prefers-color-scheme",
  CONTRAST: "prefers-contrast"
} as const;

const SchemeValue = {
  LIGHT: "light",
  DARK: "dark"
} as const;

const ContrastValue = {
  MORE: "more",
  NO_PREFERENCE: "no-preference"
} as const;

/** Whether the theme of `kind` matches `feature: value`; an unknown value never matches, as in browsers. */
export function themeMatches({ kind, feature, value }: { kind: number; feature: string; value: string }) {
  const isHighContrast = HIGH_CONTRAST_KINDS.has(kind);
  if (feature === MediaFeature.SCHEME) {
    return value === SchemeValue.LIGHT ? LIGHT_KINDS.has(kind) : value === SchemeValue.DARK && !LIGHT_KINDS.has(kind);
  }

  return value === ContrastValue.MORE ? isHighContrast : value === ContrastValue.NO_PREFERENCE && !isHighContrast;
}

/**
 * The query as it reads under a theme: each theme feature replaced by one that always or never matches, so the browser
 * answers what is around it (`not`, `and`, `or`, a media type, other features, nesting).
 */
export function underTheme({ query, kind }: { query: string; kind: number }) {
  return query.replaceAll(THEME_FEATURE, text => {
    // Without a value, `(prefers-contrast)` asks for any, and a theme has `more` alone
    const [feature = "", value = ContrastValue.MORE] = text
      .slice(1, -1)
      .toLowerCase()
      .split(":")
      .map(part => part.trim());
    return themeMatches({
      kind,
      feature,
      value
    })
      ? ALWAYS
      : NEVER;
  });
}

/** What `installColorScheme` reads of the browser's own answer. */
interface NativeQuery {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

/** What a {@link ThemeQuery} asks. */
interface Asked {
  media: string;
  /** The browser's answer to the query under the theme of the moment. */
  ask(): NativeQuery;
  /** The queries with a listener, which are told of a theme change; one without is read when it is asked. */
  listened: Set<ThemeQuery>;
}

/** The `MediaQueryList` of a query that depends on the theme. */
class ThemeQuery extends EventTarget {
  readonly media: string;
  readonly #asked: Asked;
  #answer: NativeQuery | undefined;
  #hasMatched = false;
  #onchange: ((event: Event) => unknown) | null = null;

  constructor(asked: Asked) {
    super();
    this.media = asked.media;
    this.#asked = asked;
  }

  get matches() {
    return this.#asked.ask().matches;
  }

  get onchange() {
    return this.#onchange;
  }

  set onchange(listener: ((event: Event) => unknown) | null) {
    this.#onchange = listener;
    this.#listen();
  }

  override addEventListener(...listener: Parameters<EventTarget["addEventListener"]>) {
    super.addEventListener(...listener);
    this.#listen();
  }

  /** The legacy listener methods of `MediaQueryList`. */
  addListener(listener: EventListener) {
    this.addEventListener("change", listener);
  }

  removeListener(listener: EventListener) {
    this.removeEventListener("change", listener);
  }

  /** From the first listener on, the page need not hold the list: it stays, as a browser's does. */
  #listen() {
    const { listened } = this.#asked;
    if (listened.has(this)) {
      return;
    }

    listened.add(this);
    this.#hasMatched = this.matches;
    this.follow();
  }

  /** Follows the answer under the theme of the moment, in place of the one before. */
  follow() {
    this.stop();
    this.#answer = this.#asked.ask();
    this.#answer.addEventListener("change", this.#settle);
    this.#settle();
  }

  stop() {
    this.#answer?.removeEventListener("change", this.#settle);
  }

  readonly #settle = () => {
    const { matches, media } = this;
    if (matches === this.#hasMatched) {
      return;
    }

    this.#hasMatched = matches;
    const event = Object.assign(new Event("change"), {
      matches,
      media
    });
    this.#onchange?.(event);
    this.dispatchEvent(event);
  };
}

/** The scope `installColorScheme` works on. */
export interface MatchMediaScope {
  matchMedia(query: string): NativeQuery;
}

/**
 * Makes `matchMedia` answer `prefers-color-scheme` and `prefers-contrast` from the active theme, wherever they are in
 * the query, and fire `change` when the theme or the rest of the query changes the answer. Differences from the web:
 * the four theme kinds map to two schemes and two contrasts. A query with neither feature is the page's own.
 */
export async function installColorScheme({ scope, port }: { scope: MatchMediaScope; port: ParityPort }) {
  const first = await port.call(ParityMember.COLOR_THEME, []);
  if (!isThemeChange(first)) {
    throw new TypeError("The host answered the color theme with something else");
  }

  let kind = first.kind;
  const listened = new Set<ThemeQuery>();
  const native = scope.matchMedia.bind(scope);

  const stop = port.subscribe(ParityMember.COLOR_THEME_CHANGED, theme => {
    if (!isThemeChange(theme)) {
      return;
    }

    kind = theme.kind;
    for (const query of listened) {
      query.follow();
    }
  });

  return combine([
    stop,
    () => {
      for (const query of listened) {
        query.stop();
      }
    },
    defineOn({
      target: scope,
      key: "matchMedia",
      value(media: string) {
        const isOfTheme =
          underTheme({
            query: media,
            kind
          }) !== media;
        return isOfTheme
          ? new ThemeQuery({
              media,
              listened,
              ask: () =>
                native(
                  underTheme({
                    query: media,
                    kind
                  })
                )
            })
          : native(media);
      }
    })
  ]);
}
