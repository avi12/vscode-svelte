// The stores: each is `fromEvent` over one value member and its change event, from `Member`
import { fromEvent } from "./from-event.ts";
import { Member } from "./members.ts";
import type { ApiPort } from "./port.ts";
import {
  type ColorThemeInfo,
  isActiveTextEditor,
  isColorTheme,
  isConfigurationSnapshot,
  isDiagnostics,
  isSession,
  isTextEditors,
  isWorkspaceFolders,
  type SessionInfo,
  type WorkspaceFolderInfo
} from "./shapes.ts";

/** Every store takes the port only to override the installed one. */
export interface StoreOptions {
  port?: ApiPort;
}

function isNullableTheme(value: unknown): value is ColorThemeInfo | null {
  return value === null || isColorTheme(value);
}

/** The editor that has focus, or null. */
export function activeTextEditor(options: StoreOptions = {}) {
  return fromEvent({
    ...options,
    event: Member.ACTIVE_TEXT_EDITOR_CHANGED,
    initial: null,
    isValid: isActiveTextEditor,
    read: ({ port }) => port.call({ member: Member.ACTIVE_TEXT_EDITOR })
  });
}

/** Every editor that shows on screen. */
export function visibleTextEditors(options: StoreOptions = {}) {
  return fromEvent({
    ...options,
    event: Member.VISIBLE_TEXT_EDITORS_CHANGED,
    initial: [],
    isValid: isTextEditors,
    read: ({ port }) => port.call({ member: Member.VISIBLE_TEXT_EDITORS })
  });
}

/** The colour theme; `kind` follows a switch from light to dark. */
export function activeColorTheme(options: StoreOptions = {}) {
  return fromEvent({
    ...options,
    event: Member.ACTIVE_COLOR_THEME_CHANGED,
    initial: null,
    isValid: isNullableTheme,
    read: ({ port }) => port.call({ member: Member.ACTIVE_COLOR_THEME })
  });
}

/** The open folders; an empty list without a folder. */
export function workspaceFolders(options: StoreOptions = {}) {
  return fromEvent<readonly WorkspaceFolderInfo[]>({
    ...options,
    event: Member.WORKSPACE_FOLDERS_CHANGED,
    initial: [],
    isValid: (value): value is readonly WorkspaceFolderInfo[] => isWorkspaceFolders(value),
    read: async ({ port }) => (await port.call({ member: Member.WORKSPACE_FOLDERS })) ?? []
  });
}

/** The section of a configuration store. */
export interface ConfigurationRequest extends StoreOptions {
  section: string;
}

/** The file of a diagnostics store. */
export interface DiagnosticsRequest extends StoreOptions {
  uri: string;
}

/** One key's lookup: `fallback` stands in while the key is unset, unread or not what `isValid` accepts. */
export interface ConfigurationKey<T> {
  fallback: T;
  isValid: (value: unknown) => value is T;
  key: string;
}

/** `getConfiguration(section)` as a snapshot of the section's keys, read again at every configuration change. */
export function configuration({ section, ...options }: ConfigurationRequest) {
  const store = fromEvent<Readonly<Record<string, unknown>>>({
    ...options,
    event: Member.CONFIGURATION_CHANGED,
    initial: {},
    isValid: isConfigurationSnapshot,
    read: ({ port }) =>
      port.call({
        args: [section],
        member: Member.GET_CONFIGURATION
      })
  });

  return {
    get current() {
      return store.current;
    },
    get error() {
      return store.error;
    },
    get loaded() {
      return store.loaded;
    },
    /** One key of the section; reading it in an `$effect` or a template subscribes like `current`. */
    get<T>({ fallback, isValid, key }: ConfigurationKey<T>) {
      const found = store.current[key];
      return isValid(found) ? found : fallback;
    }
  };
}

/** The problems of one file (`uri` as a string), kept fresh. */
export function diagnostics({ uri, ...options }: DiagnosticsRequest) {
  return fromEvent({
    ...options,
    event: Member.DIAGNOSTICS_CHANGED,
    initial: [],
    isValid: isDiagnostics,
    read: ({ port }) =>
      port.call({
        args: [uri],
        member: Member.GET_DIAGNOSTICS
      })
  });
}

/** Which account: an auth provider and the scopes asked of it. */
export interface SessionRequest extends StoreOptions {
  providerId: string;
  scopes: readonly string[];
}

function isNullableSession(value: unknown): value is SessionInfo | null {
  return isSession(value);
}

/**
 * The signed in account of an auth provider, read silently (never a prompt), without its token. Null when there is
 * no session or the extension may not use one.
 */
export function authSession({ providerId, scopes, ...options }: SessionRequest) {
  return fromEvent({
    ...options,
    event: Member.SESSIONS_CHANGED,
    initial: null,
    isValid: isNullableSession,
    async read({ port }) {
      const session = await port.call({
        args: [providerId, scopes, { silent: true }],
        member: Member.GET_SESSION
      });
      return isSession(session) ? session : null;
    }
  });
}
