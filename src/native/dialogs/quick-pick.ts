// A quick pick with icons and item buttons, which VS Code's `showQuickPick` has neither of
import { QuickPickItemKind, ThemeIcon, window } from "vscode";
import type { CancellationToken, QuickPick, QuickPickItem } from "vscode";

/** A button at the end of an item's row, drawn as a codicon. */
export interface PickButton {
  /** The codicon's name, such as `trash`. */
  iconId: string;
  tooltip?: string;
}

/** What the quick pick shows for a value, and how that value comes back. */
export interface PickItem<Value> {
  value: Value;
  label: string;
  description?: string;
  detail?: string;
  /** A codicon's name shown before the label. */
  iconId?: string;
  buttons?: readonly PickButton[];
  picked?: boolean;
}

/** A line between groups of items. */
export interface PickSeparator {
  separator: string;
}

/** What {@link pickValues} changes in the quick pick that is open. */
export interface PickControls<Value> {
  /** Replaces the items, keeping the filter text and what is selected, as when a button deleted one. */
  setItems(items: readonly (PickItem<Value> | PickSeparator)[]): void;
  hide(): void;
}

/** What {@link pickValues} works on. */
export interface PickOptions<Value> {
  items: readonly (PickItem<Value> | PickSeparator)[];
  title?: string;
  placeholder?: string;
  canPickMany?: boolean;
  matchOnDescription?: boolean;
  matchOnDetail?: boolean;
  ignoreFocusOut?: boolean;
  /** Closes the pick when cancelled. */
  token?: CancellationToken;
  /** Called when the user presses an item's button; the pick stays open. */
  onButton?(event: { item: PickItem<Value>; button: PickButton }, controls: PickControls<Value>): unknown;
}

type Shown<Value> = QuickPickItem & { source: PickItem<Value> | undefined };

function isSeparator<Value>(entry: PickItem<Value> | PickSeparator): entry is PickSeparator {
  return "separator" in entry;
}

function shown<Value>(entry: PickItem<Value> | PickSeparator) {
  if (isSeparator(entry)) {
    return {
      label: entry.separator,
      kind: QuickPickItemKind.Separator,
      source: undefined
    };
  }

  const { label, description, detail, iconId, buttons = [], picked } = entry;
  return {
    label,
    ...(description === undefined ? {} : { description }),
    ...(detail === undefined ? {} : { detail }),
    ...(picked === undefined ? {} : { picked }),
    ...(iconId === undefined ? {} : { iconPath: new ThemeIcon(iconId) }),
    buttons: buttons.map(({ iconId: icon, tooltip }) => ({
      iconPath: new ThemeIcon(icon),
      ...(tooltip === undefined ? {} : { tooltip })
    })),
    source: entry
  };
}

/** Shows the quick pick; resolves with the values of the items accepted, `undefined` when it was dismissed. */
export function pickValues<Value>(options: PickOptions<Value>) {
  const pick: QuickPick<Shown<Value>> = window.createQuickPick();
  const { title, placeholder, canPickMany, matchOnDescription, matchOnDetail, ignoreFocusOut, token, onButton } =
    options;
  pick.items = options.items.map(entry => shown(entry));
  Object.assign(pick, {
    ...(title === undefined ? {} : { title }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(canPickMany === undefined ? {} : { canSelectMany: canPickMany }),
    ...(matchOnDescription === undefined ? {} : { matchOnDescription }),
    ...(matchOnDetail === undefined ? {} : { matchOnDetail }),
    ...(ignoreFocusOut === undefined ? {} : { ignoreFocusOut })
  });

  if (canPickMany === true) {
    pick.selectedItems = pick.items.filter(item => item.source?.picked === true);
  }

  return new Promise<Value[] | undefined>(resolve => {
    let accepted: Value[] | undefined;
    const controls: PickControls<Value> = {
      setItems(items) {
        const selected = new Set(pick.selectedItems.map(({ source }) => source));
        pick.items = items.map(entry => shown(entry));
        pick.selectedItems = pick.items.filter(item => selected.has(item.source));
      },
      hide: () => pick.hide()
    };
    const listeners = [
      pick.onDidAccept(() => {
        accepted = pick.selectedItems.flatMap(({ source }) => (source === undefined ? [] : [source.value]));
        pick.hide();
      }),
      pick.onDidTriggerItemButton(({ item, button }) => {
        const index = (item.buttons ?? []).indexOf(button);
        const pressed = item.source?.buttons?.[index];
        if (item.source !== undefined && pressed !== undefined) {
          void onButton?.(
            {
              item: item.source,
              button: pressed
            },
            controls
          );
        }
      }),
      token?.onCancellationRequested(() => pick.hide()),
      pick.onDidHide(() => {
        for (const listener of listeners) {
          listener?.dispose();
        }

        pick.dispose();
        resolve(accepted);
      })
    ];
    pick.show();
  });
}

/** Shows the quick pick for one choice; resolves with the value chosen, `undefined` when it was dismissed. */
export async function pickValue<Value>(options: Omit<PickOptions<Value>, "canPickMany">) {
  const [value] = (await pickValues(options)) ?? [];
  return value;
}
