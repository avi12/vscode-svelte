import { defineSurround } from "vscode-svelte/entrypoints";

import { COMPONENTS } from "@/utils/components.ts";

// Pass `insertImport(document, { name, from, isDefault })` as well to place the import with your own parser
export default defineSurround({
  components: () => COMPONENTS
});
