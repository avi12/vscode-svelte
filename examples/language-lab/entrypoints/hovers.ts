import { defineHoverProvider } from "vscode-svelte/entrypoint";

import { LANGUAGE } from "@/utils/ids.ts";
import { hoverProvider } from "@/utils/providers/hovers.ts";

export default defineHoverProvider({
  selector: LANGUAGE,
  createProvider: () => hoverProvider
});
