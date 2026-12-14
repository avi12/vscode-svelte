// A `defineTerminal` pseudoterminal that hands its child process to the swapped code
import type { Case } from "#matrix/cases/context.ts";
import { marked } from "#matrix/cases/reads.ts";

const NAME = "entrypoints/pty.ts";
const COMMAND_ID = "hot.pty";
const TERMINAL = "hot-pty";

const SOURCE = `import { spawn } from "node:child_process";
import { EventEmitter } from "vscode";
import { defineTerminal } from "vscode-svelte/entrypoints";

import { mark } from "@/utils/trace.ts";

const VERSION = "pty-v1";
mark("pty", VERSION);
const seen = ((globalThis as any).hotPty ??= { opens: 0, closes: 0, adopted: "none" });

function createPty() {
  const written = new EventEmitter<string>();
  let child: any;
  return {
    onDidWrite: written.event,
    handoffVersion: 1,
    open() {
      child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: "ignore",
        windowsHide: true
      });
      seen.pid = child.pid;
      seen.opens++;
    },
    close() {
      seen.closes++;
      child?.kill();
    },
    handoff() {
      const held = child;
      child = undefined;
      return held;
    },
    adopt(state: any) {
      child = state;
      seen.adopted = VERSION + (state.pid === seen.pid ? " same process" : " another process");
    }
  };
}

export default defineTerminal({
  command: "${COMMAND_ID}",
  createOptions: () => ({ name: "${TERMINAL}", pty: createPty() })
});
`;

const RUN = `await vscode.commands.executeCommand("${COMMAND_ID}");`;
/** What happened to the pseudoterminal, and whether its child process runs. */
const STATE = `const seen = globalThis.hotPty;
  if (!seen?.pid) return "not open";
  let alive = true;
  try { process.kill(seen.pid, 0); } catch { alive = false; }
  const terminals = vscode.window.terminals.filter(found => found.name === "${TERMINAL}").length;
  return \`opens \${seen.opens}, closes \${seen.closes}, adopted \${seen.adopted}, alive \${alive}, terminals \${terminals}\`;`;

export const terminalCases: Case[] = [
  {
    change: "defineTerminal: a pseudoterminal hands its process to the swapped code",
    async run(context) {
      await context.fixture.write({
        name: NAME,
        text: SOURCE
      });
      await context.host({
        code: `${RUN} ${STATE}`,
        expected: "opens 1, closes 0, adopted none, alive true, terminals 1"
      });
      await context.fixture.edit({
        name: NAME,
        from: "pty-v1",
        to: "pty-v2"
      });
      await context.host({
        code: marked("pty"),
        expected: "pty-v2"
      });
      // The swap alone ends nothing; the new code takes the terminal over once its command asks for it again
      await context.host({
        code: STATE,
        expected: "opens 1, closes 0, adopted none, alive true, terminals 1"
      });
      await context.host({
        code: `${RUN} ${STATE}`,
        expected: "opens 1, closes 0, adopted pty-v2 same process, alive true, terminals 1"
      });
      await context.host({
        code: `vscode.window.terminals.find(found => found.name === "${TERMINAL}")?.dispose(); ${STATE}`,
        expected: "closes 1, adopted pty-v2 same process, alive false, terminals 0"
      });
      await context.fixture.remove(NAME);
    }
  }
];
