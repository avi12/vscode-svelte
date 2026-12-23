import { withHyphens } from "#generate";

/** The version of the format VS Code reads from `contributes.css.customData` and `contributes.html.customData`. */
const VERSION = 1.1;

/** The text of a custom data file that holds `data`. */
export function customDataText(data: object) {
  return withHyphens(
    `${JSON.stringify(
      {
        version: VERSION,
        ...data
      },
      undefined,
      2
    )}\n`
  );
}
