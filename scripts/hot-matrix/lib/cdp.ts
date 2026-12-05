// The little of the Chrome DevTools Protocol the matrix needs: evaluating in the workbench and in its webviews
import { readFile } from "node:fs/promises";
import path from "node:path";

import * as z from "zod";

const PORT_FILE = "DevToolsActivePort";
const CALL_MILLISECONDS = 10_000;
/** A device page's address: a secret path on the loopback address. */
const DEVICE_PAGE = /^http:\/\/127\.0\.0\.1:\d+\/[^/]+\/$/u;
const targetSchema = z.array(
  z.object({
    type: z.string(),
    url: z.string(),
    webSocketDebuggerUrl: z.string().optional()
  })
);
const answerSchema = z.object({
  result: z
    .object({
      result: z.object({ value: z.unknown().optional() }),
      exceptionDetails: z.unknown().optional()
    })
    .optional()
});

/** Evaluates `expression` in the target behind the socket `url`. */
async function evaluateIn({ url, expression }: { url: string; expression: string }) {
  const socket = new WebSocket(url);
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const timer = setTimeout(() => reject(new Error("the DevTools target did not answer")), CALL_MILLISECONDS);
  socket.addEventListener("error", () => reject(new Error("cannot reach the DevTools target")));
  socket.addEventListener("open", () => {
    const params = {
      expression,
      returnByValue: true,
      awaitPromise: true
    };
    socket.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params
      })
    );
  });
  socket.addEventListener("message", ({ data }) => {
    const { result } = answerSchema.parse(JSON.parse(String(data)));
    resolve(result?.exceptionDetails === undefined ? result?.result.value : undefined);
  });
  try {
    return await promise;
  } finally {
    clearTimeout(timer);
    socket.close();
  }
}

/** The DevTools of the VS Code whose user data is in `userData`. */
export function devTools(userData: string) {
  async function targets() {
    const [port = ""] = (await readFile(path.join(userData, PORT_FILE), "utf8")).split("\n");
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    return targetSchema.parse(await response.json());
  }

  return {
    /** Evaluates in the workbench's page. */
    async workbench(expression: string) {
      const page = (await targets()).find(({ type, url }) => type === "page" && url.includes("workbench"));
      const url = page?.webSocketDebuggerUrl;
      if (url === undefined) {
        throw new Error("no workbench page");
      }

      return evaluateIn({
        url,
        expression
      });
    },
    /** What `expression` answers in each device page open in the integrated browser. */
    async browsers(expression: string) {
      const found = (await targets()).filter(({ url }) => DEVICE_PAGE.test(url));
      const answers = await Promise.all(
        found.map(({ webSocketDebuggerUrl: url }) =>
          url === undefined
            ? undefined
            : evaluateIn({
                url,
                expression
              }).catch(() => undefined)
        )
      );
      return answers.filter(answer => answer !== undefined && answer !== null);
    },
    /**
     * What `expression`, with `page` the shown document, answers in each webview; those that answer nothing are left
     * out.
     */
    async webviews(expression: string) {
      const inFrame = `(() => {
        const frame = document.querySelector("iframe");
        const page = frame?.contentDocument;
        return page ? (${expression}) : undefined;
      })()`;
      const found = (await targets()).filter(({ url }) => url.startsWith("vscode-webview:"));
      const answers = await Promise.all(
        found.map(({ webSocketDebuggerUrl: url }) =>
          url === undefined
            ? undefined
            : evaluateIn({
                url,
                expression: inFrame
              }).catch(() => undefined)
        )
      );
      return answers.filter(answer => answer !== undefined && answer !== null);
    }
  };
}

export type DevTools = ReturnType<typeof devTools>;
