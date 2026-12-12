// The plain data of a title bar action: where it shows and the states it steps through. One schema, from which the
// types are inferred, checks a definition where it crosses into the runtime
import type * as mini from "zod/mini";

import type { Icon } from "#entrypoint/icons/icon.ts";
import { isIcon } from "#runtime/shared/icons/icon.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

/** The places VS Code lets an extension put a command button in, at the top of an area or in the status bar. */
export const TitleBarPlace = {
  /** The editor's title bar, beside its tabs. */
  EDITOR_TITLE: "editorTitle",
  /** The editor title's run button, which collects the run commands in one dropdown. */
  EDITOR_TITLE_RUN: "editorTitleRun",
  /** The title bar of one view, by its id. */
  VIEW_TITLE: "viewTitle",
  /** The window's title bar beside the command center; a proposed menu (`contribTitleBar`). */
  TITLE_BAR: "titleBar",
  /** The status bar, as text with a codicon. */
  STATUS_BAR: "statusBar"
} as const;

/** One of {@link TitleBarPlace}'s values. */
export type TitleBarPlace = (typeof TitleBarPlace)[keyof typeof TitleBarPlace];

/** Which side of the status bar an item sits on. */
export const StatusBarSide = {
  LEFT: "left",
  RIGHT: "right"
} as const;

/** One of {@link StatusBarSide}'s values. */
export type StatusBarSide = (typeof StatusBarSide)[keyof typeof StatusBarSide];

const STATE_ID = /^[\w-]+$/u;

function buildAction(z: typeof mini) {
  const when = z.optional(z.string());
  const order = z.optional(z.number());
  const state = z.object({
    id: z.string().check(z.regex(STATE_ID)),
    title: z.string().check(z.minLength(1)),
    icon: z.optional(z.custom<Icon>(isIcon)),
    text: z.optional(z.string())
  });
  function inMenu<Place extends TitleBarPlace>(place: Place) {
    return z.object({
      place: z.literal(place),
      when,
      order
    });
  }
  const placement = z.union([
    inMenu(TitleBarPlace.EDITOR_TITLE),
    inMenu(TitleBarPlace.EDITOR_TITLE_RUN),
    inMenu(TitleBarPlace.TITLE_BAR),
    z.object({
      place: z.literal(TitleBarPlace.VIEW_TITLE),
      viewId: z.string().check(z.minLength(1)),
      when,
      order
    }),
    z.object({
      place: z.literal(TitleBarPlace.STATUS_BAR),
      side: z.optional(z.enum(StatusBarSide)),
      priority: z.optional(z.number())
    })
  ]);
  return z.object({
    command: z.string().check(z.minLength(1)),
    title: z.string().check(z.minLength(1)),
    category: z.optional(z.string()),
    states: z.array(state).check(z.minLength(1)),
    initialState: z.optional(z.string()),
    places: z.array(placement)
  });
}

/** The plain data of a title bar action, as written. */
export type TitleBarActionData = mini.input<ReturnType<typeof buildAction>>;
/** One state of an action: its title, its icon in a title bar, and its text in the status bar. */
export type TitleBarState = TitleBarActionData["states"][number];
/** One place an action shows in. */
export type TitleBarPlacement = TitleBarActionData["places"][number];

/** Whether a value is a title bar action's plain data, checked where a definition reaches the runtime. */
export const isTitleBarActionData = lazyGuard(buildAction);
