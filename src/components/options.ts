// The closed sets and value shapes the components take
import type { Snippet } from "svelte";
import type { HTMLLabelAttributes } from "svelte/elements";

/** A control's visible name: the `label` string, or children (text and elements, as in HTML), which take its place. */
export type Labelled =
  | {
      label: string;
      children?: Snippet;
    }
  | {
      label?: string;
      children: Snippet;
    };

/** How a `Button` looks: VS Code's primary or secondary button, one without a fill, or one for an icon. */
export const ButtonAppearance = {
  PRIMARY: "primary",
  SECONDARY: "secondary",
  TRANSPARENT: "transparent",
  ICON: "icon"
} as const;

/** One of {@link ButtonAppearance}'s values. */
export type ButtonAppearance = (typeof ButtonAppearance)[keyof typeof ButtonAppearance];

/** What a `TextField` takes. */
export const TextFieldType = {
  TEXT: "text",
  PASSWORD: "password",
  SEARCH: "search",
  EMAIL: "email",
  URL: "url"
} as const;

/** One of {@link TextFieldType}'s values. */
export type TextFieldType = (typeof TextFieldType)[keyof typeof TextFieldType];

/** A choice of a `Select` or a `RadioGroup`. */
export interface Option<Value extends string = string> {
  value: Value;
  label: string;
  /** Muted text after the label. */
  detail?: string;
  disabled?: boolean;
  /** A row of a `TreeSelect` that does something: picking it calls `onselect`, and the value stays. */
  isAction?: boolean;
  /**
   * A `TreeSelect` choice in no group that reads as a row of a group, not as a heading: normal weight, the check mark's
   * room at the start, its name lined up with the grouped choices.
   */
  isRow?: boolean;
}

/** Choices of a `Select` under one heading. */
export interface OptionGroup<Value extends string = string> {
  label: string;
  options: readonly Option<Value>[];
}

/** A choice of a `SegmentedControl`. */
export interface Segment<Value extends string = string> extends Option<Value> {
  /** Passed to the segment's element, such as a `title`. */
  attributes?: HTMLLabelAttributes;
}

/** Which side of its button a `Menu` opens on. */
export const MenuDirection = {
  DOWN: "down",
  UP: "up"
} as const;

/** One of {@link MenuDirection}'s values. */
export type MenuDirection = (typeof MenuDirection)[keyof typeof MenuDirection];

/** The edge of its button a `Menu` lines up with. */
export const MenuAlign = {
  START: "start",
  END: "end"
} as const;

/** One of {@link MenuAlign}'s values. */
export type MenuAlign = (typeof MenuAlign)[keyof typeof MenuAlign];

/** A tab of `Tabs`. */
export interface TabItem<TabId extends string = string> {
  id: TabId;
  label: string;
  /** Shown as a badge after the label. */
  badge?: number;
}

/** A column of a `Table`. */
export interface TableColumn<Row> {
  key: keyof Row & string;
  label: string;
}

/** What a `LiveRegion` is for, which sets how assistive technology announces what changes in it. */
export const LiveRegionRole = {
  STATUS: "status",
  LOG: "log",
  ALERT: "alert"
} as const;

/** One of {@link LiveRegionRole}'s values. */
export type LiveRegionRole = (typeof LiveRegionRole)[keyof typeof LiveRegionRole];
