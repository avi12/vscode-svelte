// Contributions and their translations
import { until } from "#matrix/lib/wait.ts";

import type { WebCase } from "./context.ts";

const ACTIVITY_BAR = `[...document.querySelectorAll(".activitybar .action-label")].map(item => item.getAttribute("aria-label")).join("|")`;

export const manifestCases: WebCase[] = [
  {
    change: "web: a contributed view container and its translation, added, edited and removed",
    async run({ extension, tools, log }) {
      const manifest = await extension.read("package.json");
      function title({ expected, isShown = true }: { expected: string; isShown?: boolean }) {
        return until({
          read: () => tools.workbench(ACTIVITY_BAR),
          isMet: seen => String(seen).includes(expected) === isShown
        });
      }
      await extension.write({
        name: "package.nls.json",
        text: `{ "container": "translated-v1" }
`
      });
      await extension.write({
        name: "package.json",
        text: JSON.stringify({
          ...JSON.parse(manifest),
          contributes: {
            viewsContainers: {
              activitybar: [
                {
                  id: "webMatrix",
                  title: "%container%",
                  icon: "$(beaker)"
                }
              ]
            },
            views: {
              webMatrix: [
                {
                  id: "webMatrix.view",
                  name: "%container%"
                }
              ]
            }
          }
        })
      });
      await title({ expected: "translated-v1" });
      await extension.write({
        name: "package.nls.json",
        text: `{ "container": "translated-v2" }
`
      });
      await title({ expected: "translated-v2" });
      await extension.write({
        name: "package.json",
        text: manifest
      });
      await title({
        expected: "translated-v2",
        isShown: false
      });
      const said = await log();
      if (said.includes("not applied")) {
        throw new Error("the contributions were not applied");
      }
    }
  }
];
