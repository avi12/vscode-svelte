import { defineViewContainer } from "vscode-svelte/entrypoint";

import { VIEW_CONTAINER } from "@/utils/ids.ts";

export default defineViewContainer({
  id: VIEW_CONTAINER,
  title: "Repo Radar",
  icon: "assets/radar.svg",
  location: "activitybar"
});
