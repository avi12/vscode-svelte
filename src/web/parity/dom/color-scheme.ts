// `matchMedia` for `prefers-color-scheme` and `prefers-contrast`, from VS Code's active color theme
import { isThemeChange } from "#web/parity/guards.ts";
import { combine, defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";
import { ColorThemeKind } from "#webview/window/schema/names.ts";

const QUERY = /^\s*\(\s*(prefers-color-scheme|prefers-contrast)\s*:\s*([a-z-]+)\s*\)\s*$/i;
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

/** The `MediaQueryList` of a query the theme answers. */
class ThemeQuery extends EventTarget {
  onchange: ((event: Event) => unknown) | null = null;
  isMatching: boolean;
  readonly media: string;
  readonly #feature: string;
  readonly #value: string;

  constructor({ media, feature, value, kind }: { media: string; feature: string; value: string; kind: number }) {
    super();
    this.media = media;
    this.#feature = feature;
    this.#value = value;
    this.isMatching = themeMatches({
      kind,
      feature,
      value
    });
  }

  get matches() {
    return this.isMatching;
  }

  update(kind: number) {
    const matches = themeMatches({
      kind,
      feature: this.#feature,
      value: this.#value
    });
    if (matches === this.isMatching) {
      return;
    }

    this.isMatching = matches;
    const event = Object.assign(new Event("change"), {
      matches,
      media: this.media
    });
    this.onchange?.(event);
    this.dispatchEvent(event);
  }

  /** The legacy listener methods of `MediaQueryList`. */
  addListener(listener: EventListener) {
    this.addEventListener("change", listener);
  }

  removeListener(listener: EventListener) {
    this.removeEventListener("change", listener);
  }
}

/** The scope `installColorScheme` works on. */
export interface MatchMediaScope {
  matchMedia(query: string): unknown;
}

/**
 * Makes `matchMedia` answer `prefers-color-scheme` and `prefers-contrast` (single-feature queries) from the active
 * theme, and fire `change` when it changes. Differences from the web: the four theme kinds map to two schemes and
 * two contrasts, and any other query is the page's own.
 */
export async function installColorScheme({ scope, port }: { scope: MatchMediaScope; port: ParityPort }) {
  const first = await port.call(ParityMember.COLOR_THEME, []);
  if (!isThemeChange(first)) {
    throw new TypeError("The host answered the color theme with something else");
  }

  let kind = first.kind;
  const queries = new Set<WeakRef<ThemeQuery>>();
  const native = scope.matchMedia.bind(scope);

  const stop = port.subscribe(ParityMember.COLOR_THEME_CHANGED, theme => {
    if (!isThemeChange(theme)) {
      return;
    }

    kind = theme.kind;
    for (const reference of queries) {
      const query = reference.deref();
      if (query === undefined) {
        queries.delete(reference);
        continue;
      }

      query.update(kind);
    }
  });

  return combine([
    stop,
    defineOn({
      target: scope,
      key: "matchMedia",
      value(media: string) {
        const [, feature, value] = QUERY.exec(media) ?? [];
        if (feature === undefined || value === undefined) {
          return native(media);
        }

        const query = new ThemeQuery({
          media,
          feature: feature.toLowerCase(),
          value: value.toLowerCase(),
          kind
        });
        queries.add(new WeakRef(query));
        return query;
      }
    })
  ]);
}
