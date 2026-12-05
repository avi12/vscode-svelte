// The shapes of the curated mapping, and the closed sets its rows choose from

/** The precedence of a counterpart: a web standard, else `chrome.*`, else VS Code's API as it is. */
export const Tier = {
  WEB: "web",
  CHROME: "chrome",
  AS_IS: "asIs"
} as const;

type Tier = (typeof Tier)[keyof typeof Tier];

/** Standard names a row may use that TypeScript's libraries do not declare. */
export const OUTSIDE_LIBRARY: ReadonlySet<string> = new Set([
  "showOpenFilePicker",
  "showSaveFilePicker",
  "showDirectoryPicker",
  "Symbol.dispose"
]);

/** `chrome.*` names a web standard already covers, which no row may choose. */
export const SUPERSEDED_BY_STANDARD = [
  {
    chrome: "notifications",
    standard: "Notification"
  },
  {
    chrome: "storage.local",
    standard: "localStorage"
  }
] as const;

export interface Row {
  tier: Tier;
  /** The counterpart: `Interface.member` or a global for `web`, `namespace.member` for `chrome`. */
  api?: string;
  /** Why a higher tier does not fit; required for `chrome`. */
  why?: string;
  /** Space separated exports that implement it, as `web.…`, `page.…` or `window.…`. */
  has?: string;
  /** The extension host already has the standard, so there is nothing to implement. */
  native?: boolean;
}

export type Namespaces = Record<string, Record<string, Row>>;

type Details = Omit<Row, "tier" | "api">;

export function web({ api, ...details }: Details & { api: string }) {
  return {
    tier: Tier.WEB,
    api,
    ...details
  } satisfies Row;
}

export function chrome({
  api,
  ...details
}: Details & {
  api: string;
  why: string;
}) {
  return {
    tier: Tier.CHROME,
    api,
    ...details
  } satisfies Row;
}

export function asIs(details: Details = {}) {
  return {
    tier: Tier.AS_IS,
    ...details
  } satisfies Row;
}

/** The same `asIs` row for each of the space separated `names`. */
export function asIsEach({ names, ...details }: Details & { names: string }) {
  return Object.fromEntries(
    names
      .trim()
      .split(/\s+/)
      .map(name => [name, asIs(details)])
  );
}
