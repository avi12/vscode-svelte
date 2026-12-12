import * as mini from "zod/mini";

// What a title bar action declares of the manifest, as the plain command declarations `vscode-dev build declare` reads:
// the action's own command for the Command Palette, and one command per state with its icon and menu entries
import type { Menus } from "#entrypoint/declared/menus.ts";
import { Menu } from "#entrypoint/declared/menus.ts";
import type { Command } from "#entrypoint/define.ts";
import type { Icon } from "#entrypoint/icons/icon.ts";
import { EntrypointKind } from "#entrypoint/kinds.ts";
import { isTitleBarActionData, TitleBarPlace } from "#runtime/entrypoints/title-bar/model.ts";
import type { TitleBarActionData, TitleBarPlacement } from "#runtime/entrypoints/title-bar/model.ts";
import { bothWhen, stateCommand, stateWhen } from "#runtime/entrypoints/title-bar/names.ts";
import { codiconOf } from "#runtime/shared/icons/icon.ts";

const NAVIGATION = "navigation";

/** A command as `build declare` reads it: a command definition's plain data. */
type CommandDeclaration = Omit<Command, "callback" | "thisArg"> & { kind: typeof EntrypointKind.COMMAND };

/** The menu each place that is a menu puts its entry in. */
const MENU_OF = {
  [TitleBarPlace.EDITOR_TITLE]: Menu.EDITOR_TITLE,
  [TitleBarPlace.EDITOR_TITLE_RUN]: Menu.EDITOR_TITLE_RUN,
  [TitleBarPlace.VIEW_TITLE]: Menu.VIEW_TITLE,
  [TitleBarPlace.TITLE_BAR]: Menu.TITLE_BAR
} as const;

/**
 * An icon as the manifest's `icon` of a command takes it: `$(codicon)` or a file of the extension. A menu reads the
 * icon from the manifest, so an inline image has no form there.
 *
 * @throws {Error} For an `svg`, `dataUri`, `text` or `glyph` icon, naming the command.
 * @example
 * manifestIcon({ icon: { codicon: "bug" }, command: "x.debug" }); // "$(bug)"
 * manifestIcon({ icon: { png: "media/run.png" }, command: "x.run" }); // "media/run.png"
 */
export function manifestIcon({ icon, command }: { icon: Icon; command: string }) {
  const codicon = codiconOf(icon);
  if (codicon !== undefined) {
    return `$(${codicon})`;
  }

  if (typeof icon === "string") {
    return icon;
  }

  if ("png" in icon) {
    return icon.png;
  }

  throw new Error(
    `${command}: a title bar button takes a codicon or an image file (.svg, .png) of the extension, as the manifest does`
  );
}

function menuEntry({ placement, when }: { placement: TitleBarPlacement; when: string | undefined }) {
  if (placement.place === TitleBarPlace.STATUS_BAR) {
    return undefined;
  }

  const viewWhen = placement.place === TitleBarPlace.VIEW_TITLE ? `view == ${placement.viewId}` : undefined;
  const order = placement.order === undefined ? "" : `@${placement.order}`;
  return {
    menu: MENU_OF[placement.place],
    entry: {
      group: `${NAVIGATION}${order}`,
      when: bothWhen({
        first: bothWhen({
          first: viewWhen,
          second: when
        }),
        second: placement.when
      })
    }
  };
}

/**
 * The command declarations of a title bar action: its own, for the Command Palette, and one per state, hidden from
 * the palette and shown in each menu place while the action is in that state.
 *
 * @example
 * titleBarDeclarations(action).map(declaration => declaration.command);
 * // ["lab.wrap", "lab.wrap.off", "lab.wrap.on"]
 */
export function titleBarDeclarations(action: TitleBarActionData) {
  const { command, title, category, states, places } = action;
  const own: CommandDeclaration = {
    kind: EntrypointKind.COMMAND,
    command,
    title,
    ...(category === undefined ? {} : { category })
  };
  const perState = states.map(state => {
    const id = stateCommand({
      command,
      stateId: state.id
    });
    const when = stateWhen({
      action,
      stateId: state.id
    });
    const entries = places.flatMap(
      placement =>
        menuEntry({
          placement,
          when
        }) ?? []
    );
    const menus: Menus = {
      [Menu.COMMAND_PALETTE]: {
        when: "false"
      }
    };
    for (const { menu, entry } of entries) {
      menus[menu] = [...[menus[menu] ?? []].flat(), entry];
    }

    return {
      kind: EntrypointKind.COMMAND,
      command: id,
      title: state.title,
      ...(category === undefined ? {} : { category }),
      ...(state.icon === undefined
        ? {}
        : {
            icon: manifestIcon({
              icon: state.icon,
              command: id
            })
          }),
      menus
    };
  });
  return [own, ...perState];
}

/**
 * The command declarations of a definition when it is a title bar action, checked; `undefined` for any other kind.
 *
 * @throws {Error} When a title bar action is not well formed.
 * @example
 * const declarations = titleBarDeclarationsOf(definition) ?? [definition];
 */
export function titleBarDeclarationsOf(definition: unknown) {
  if (Object(definition).kind !== EntrypointKind.TITLE_BAR_ACTION) {
    return undefined;
  }

  // `build` runs outside an extension host, where nothing has handed the runtime its zod yet
  globalThis.vscodeSvelteZod ??= mini;

  if (!isTitleBarActionData(definition)) {
    throw new Error(`The title bar action "${String(Object(definition).command)}" is not well formed`);
  }

  return titleBarDeclarations(definition);
}
