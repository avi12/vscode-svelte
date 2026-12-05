import { defineCommand } from "vscode-svelte/entrypoint";
import { askText, notify, pickValue, Place, runWithProgress, Severity } from "vscode-svelte/native";
import type { PickItem } from "vscode-svelte/native";

import { COMMAND } from "@/utils/ids.ts";

const STEPS = 4;
const STEP_MILLISECONDS = 300;
const PERCENT = 100;

/** The fruits on offer; a button on a row removes it from the list. */
const FRUITS: PickItem<string>[] = [
  {
    value: "apple",
    label: "Apple",
    iconId: "circle-filled",
    description: "red",
    buttons: [
      {
        iconId: "trash",
        tooltip: "Remove"
      }
    ]
  },
  {
    value: "banana",
    label: "Banana",
    iconId: "circle-outline",
    description: "yellow",
    buttons: [
      {
        iconId: "trash",
        tooltip: "Remove"
      }
    ]
  }
];

/** A quick pick with icons and row buttons, an input box that checks the name, progress and a notification. */
async function showNativeSurfaces() {
  let items = [...FRUITS];
  const fruit = await pickValue({
    title: "Pick a fruit",
    items,
    onButton({ item }, controls) {
      items = items.filter(({ value }) => value !== item.value);
      controls.setItems(items);
    }
  });
  if (fruit === undefined) {
    return;
  }

  const name = await askText({
    title: "Name the basket",
    prompt: `Something to keep the ${fruit} in`,
    validate: text => (text.trim() === "" ? "A basket needs a name" : undefined)
  });
  if (name === undefined) {
    return;
  }

  await runWithProgress({
    title: `Packing ${name}`,
    place: Place.NOTIFICATION,
    isCancellable: true,
    async task(report, token) {
      for (let step = 1; step <= STEPS && !token.isCancellationRequested; step++) {
        await new Promise(resolve => setTimeout(resolve, STEP_MILLISECONDS));
        report({
          percent: (step * PERCENT) / STEPS,
          message: `Step ${step}`
        });
      }
    }
  });
  await notify({
    severity: Severity.INFO,
    message: `${name} is packed`,
    actions: [
      {
        label: "Fine",
        value: true
      }
    ]
  });
}

export default defineCommand({
  command: COMMAND.NATIVE,
  callback: showNativeSurfaces
});
