import { defineViewContainer, ViewContainerLocation } from "vscode-svelte/entrypoints";

import { VIEW_CONTAINER } from "@/utils/ids.ts";

export default defineViewContainer({
  id: VIEW_CONTAINER,
  title: "Host Only",
  icon: "$(checklist)",
  location: ViewContainerLocation.ACTIVITY_BAR
});
