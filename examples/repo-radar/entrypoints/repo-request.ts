import { window } from "vscode";
import { defineRequest } from "vscode-svelte/entrypoints";

import { publish } from "@/utils/latest.ts";
import { isRepository } from "@/utils/protocol.ts";

// A request in flight during a hot swap is neither cancelled nor sent again: the new `onResponse` gets it. In `dev` it
// leaves through your `http.proxy` settings, as the built extension's `fetch` does
const repositoryRequest = defineRequest({
  id: "repository",
  async onResponse({ response }) {
    const body: unknown = await response.json();
    if (!isRepository(body)) {
      window.setStatusBarMessage(`Repo Radar: GitHub answered ${response.status}`);
      return;
    }

    publish(body);
  }
});

export default repositoryRequest;

/** Asks GitHub for the repository again. */
export function refresh() {
  return repositoryRequest.send({ input: "https://api.github.com/repos/microsoft/vscode" });
}
