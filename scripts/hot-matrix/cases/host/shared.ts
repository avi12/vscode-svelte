// What the host module cases change and run the same way
import type { Case, Context } from "#matrix/cases/context.ts";

export function run(command: string) {
  return `return vscode.commands.executeCommand("${command}")`;
}

export function edit({ context, name, from, to }: { context: Context; name: string; from: string; to: string }) {
  return context.fixture.edit({
    name,
    from,
    to
  });
}

/** A change of one host module's version, read back by `code` from the extension host. */
export function versioned({ change, file, from, code }: { change: string; file: string; from: string; code: string }) {
  const to = from.replace("-v1", "-v2");
  return {
    change,
    async run(context) {
      await edit({
        context,
        name: file,
        from,
        to
      });
      await context.host({
        code,
        expected: to
      });
    }
  } satisfies Case;
}
