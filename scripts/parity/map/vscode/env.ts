import { asIs, asIsEach, chrome, web } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

const NO_ACCOUNTS = "Credential Management signs in to a site; it hands out no OAuth token for a provider";
const NO_LISTING = "No web API lists extensions";

export const ENVIRONMENT: Namespaces = {
  env: {
    appName: web({
      api: "Navigator.userAgent",
      has: "window.env.appName"
    }),
    language: web({
      api: "Navigator.language",
      has: "web.navigator.language web.navigator.languages window.env.language"
    }),
    clipboard: web({
      api: "Navigator.clipboard",
      has: "web.navigator.clipboard.readText web.navigator.clipboard.writeText window.env.clipboard"
    }),
    openExternal: web({
      api: "open",
      has: "web.open page.open window.env.openExternal"
    }),
    uiKind: asIs({ has: "window.env.uiKind" }),
    machineId: chrome({
      api: "instanceID.getID",
      why: "The web deliberately has no stable machine identifier"
    }),
    ...asIsEach({
      names: `appRoot appHost uriScheme sessionId isNewAppInstall isTelemetryEnabled remoteName shell logLevel
        onDidChangeTelemetryEnabled onDidChangeShell onDidChangeLogLevel createTelemetryLogger asExternalUri`
    })
  },
  commands: {
    registerCommand: chrome({
      api: "commands.onCommand",
      why: "Key events reach a page only; no web API names a command",
      has: "web.chrome.commands.onCommand"
    }),
    getCommands: chrome({
      api: "commands.getAll",
      why: "No web API lists commands",
      has: "web.chrome.commands.getAll"
    }),
    executeCommand: asIs({
      why: "chrome.commands cannot run a command",
      has: "window.commands.executeCommand"
    }),
    registerTextEditorCommand: asIs()
  },
  extensions: {
    getExtension: chrome({
      api: "management.get",
      why: NO_LISTING,
      has: "web.chrome.management.get"
    }),
    all: chrome({
      api: "management.getAll",
      why: NO_LISTING,
      has: "web.chrome.management.getAll"
    }),
    onDidChange: chrome({
      api: "management.onEnabled",
      why: NO_LISTING
    })
  },
  authentication: {
    getSession: chrome({
      api: "identity.getAuthToken",
      why: NO_ACCOUNTS,
      has: "web.chrome.identity.getAuthToken"
    }),
    getAccounts: chrome({
      api: "identity.getAccounts",
      why: NO_ACCOUNTS
    }),
    onDidChangeSessions: chrome({
      api: "identity.onSignInChanged",
      why: NO_ACCOUNTS
    }),
    registerAuthenticationProvider: asIs()
  },
  l10n: {
    t: chrome({
      api: "i18n.getMessage",
      why: "Intl formats values but looks up no messages (vscode-svelte/i18n mirrors this, outside src/web)"
    }),
    ...asIsEach({ names: "bundle uri" })
  }
};
