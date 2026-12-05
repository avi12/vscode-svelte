// `chrome.identity.getAuthToken` over one of VS Code's authentication providers
import * as z from "zod";

import type { EditorHost } from "#web/core/host.ts";
import { parseOrThrow } from "#web/core/parse.ts";

/** Which sign-in `chrome.identity` uses. */
export interface IdentityOptions {
  /** A provider's id, such as `github` or `microsoft`: a Chrome extension's is always Google. */
  provider: string;
  /** The scopes when a call names none, as `oauth2.scopes` of a Chrome manifest. */
  scopes?: readonly string[];
}

const details = z.strictObject({
  interactive: z.boolean().default(false),
  scopes: z.array(z.string()).optional()
});

/** `chrome.identity` over one provider. */
export function createIdentity({
  host,
  options
}: {
  host: Pick<EditorHost, "getSession">;
  options: IdentityOptions | undefined;
}) {
  return {
    async getAuthToken(given: z.input<typeof details> = {}) {
      if (options === undefined) {
        throw new Error("chrome.identity.getAuthToken: name the provider in the `identity` option");
      }

      const { interactive, scopes } = parseOrThrow({
        schema: details,
        input: given
      });
      const session = await host.getSession({
        provider: options.provider,
        scopes: scopes ?? [...(options.scopes ?? [])],
        isInteractive: interactive
      });
      if (session === undefined) {
        throw new Error("OAuth2 not granted or revoked.");
      }

      return {
        token: session.accessToken,
        grantedScopes: [...session.scopes]
      };
    }
  };
}
