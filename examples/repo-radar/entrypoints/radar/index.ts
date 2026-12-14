import { defineWebviewViewProvider } from "vscode-svelte/entrypoints";

import { RADAR_VIEW, VIEW_CONTAINER } from "@/utils/ids.ts";
import { createRadarView } from "@/utils/radar-view.ts";

export default defineWebviewViewProvider({
  viewId: RADAR_VIEW,
  view: {
    name: "Radar",
    container: VIEW_CONTAINER
  },
  createProvider: createRadarView
});
