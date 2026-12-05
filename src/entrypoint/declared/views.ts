// The views and view containers, declared in code: `build` and `dev` write them into `contributes.views` and
// `contributes.viewsContainers`
import { EntrypointKind } from "#entrypoint/kinds.ts";

/** Where a view container sits, as `contributes.viewsContainers` names the places. */
export const ViewContainerLocation = {
  ACTIVITY_BAR: "activitybar",
  PANEL: "panel",
  SECONDARY_SIDEBAR: "secondarySidebar"
} as const;

/** VS Code's own view containers, which take views without being declared. */
export const BuiltInViewContainer = {
  EXPLORER: "explorer",
  SCM: "scm",
  DEBUG: "debug",
  TEST: "test",
  REMOTE: "remote"
} as const;

/** How a view first shows: open, hidden, or collapsed in its container. */
export const ViewVisibility = {
  VISIBLE: "visible",
  HIDDEN: "hidden",
  COLLAPSED: "collapsed"
} as const;

/** One of VS Code's own containers, or the `id` of one a {@link defineViewContainer} declares. */
export type ViewContainerId = (typeof BuiltInViewContainer)[keyof typeof BuiltInViewContainer] | (string & {});

/** A view's entry in `contributes.views`, under its container; the `id` is the provider's `viewId`. */
export interface View {
  /** What the view's header shows. */
  name: string;
  container: ViewContainerId;
  /** A path or `$(codicon)`, shown where the view stands as an icon. */
  icon?: string | undefined;
  when?: string | undefined;
  /** The name where the container's title does not show, as once the view is moved. */
  contextualTitle?: string | undefined;
  visibility?: (typeof ViewVisibility)[keyof typeof ViewVisibility] | undefined;
}

/** A view container, as `contributes.viewsContainers` takes it. */
export interface ViewContainer {
  /** The name views give as their `container`. */
  id: string;
  title: string;
  /** A path or `$(codicon)`. */
  icon: string;
  location: (typeof ViewContainerLocation)[keyof typeof ViewContainerLocation];
}

/** An entrypoint that declares one view container; it registers nothing. */
export function defineViewContainer(container: ViewContainer) {
  return {
    ...container,
    kind: EntrypointKind.VIEW_CONTAINER
  } as const;
}
