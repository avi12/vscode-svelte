// `chrome.commands` over the contributed commands and their default key bindings
import * as z from "zod";

import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost } from "#web/core/host.ts";
import { Platform, platformName } from "#web/core/platform.ts";

const manifest = z.looseObject({
  contributes: z.looseObject({
    commands: z
      .array(
        z.looseObject({
          command: z.string(),
          title: z.unknown()
        })
      )
      .default([]),
    keybindings: z.unknown()
  })
});
const keybinding = z.looseObject({
  command: z.string(),
  key: z.string().optional(),
  win: z.string().optional(),
  mac: z.string().optional(),
  linux: z.string().optional()
});

/** The manifest's field with the platform's own key. */
function platformField() {
  const platform = platformName();
  if (platform === Platform.WINDOWS) {
    return "win";
  }

  return platform === Platform.MAC ? "mac" : "linux";
}

/** `chrome.commands` for one generation. */
export function createCommands({
  disposal,
  host,
  packageJSON,
  handled
}: {
  disposal: Disposal;
  host: Pick<EditorHost, "registerCommand">;
  packageJSON: unknown;
  /** The contributed command ids `onCommand` answers; no entrypoint of their own may register them too. */
  handled: readonly string[];
}) {
  const onCommand = new ChromeEvent<[command: string]>({
    disposal,
    source(emit) {
      if (handled.length === 0) {
        throw new Error("chrome.commands.onCommand: name the command ids in the `commands` option");
      }

      const registrations = handled.map(command =>
        host.registerCommand({
          command,
          callback: () => emit(command)
        })
      );
      return () => {
        for (const registration of registrations) {
          registration.dispose();
        }
      };
    }
  });

  return {
    /** The shortcut is the manifest's default: VS Code does not tell what the user bound instead. */
    async getAll() {
      const contributes = manifest.safeParse(packageJSON).data?.contributes;
      const bindings = [contributes?.keybindings ?? []]
        .flat()
        .flatMap(binding => keybinding.safeParse(binding).data ?? []);
      return (contributes?.commands ?? []).map(({ command, title }) => {
        const binding = bindings.find(candidate => candidate.command === command);
        return {
          name: command,
          description: typeof title === "string" ? title : "",
          shortcut: binding?.[platformField()] ?? binding?.key ?? ""
        };
      });
    },
    onCommand
  };
}
