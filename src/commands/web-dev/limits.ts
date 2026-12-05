/** What `dev --web` cannot do, said as it starts. */
export const WEB_LIMITS = [
  "Contributions, manifest edits and `_locales` translations: pending until you reload the window (swapping them here is not built yet)",
  "Node builtins other than `events` and `path`: an import of one fails with its name (a web worker has no files, processes or sockets)",
  "`chrome.downloads` and `devicePage`: not in a web worker, which has no Downloads folder and cannot listen on a port",
  "A request in flight is handed to the next version only when it is a GET or HEAD without a `signal`",
  "`for await` and async generators do not carry an entrypoint's scope; plain `await` does",
  "Each dependency is bundled alone, so two that share a third get a copy each",
  "Workers, language servers and TypeScript server plugins: not run or swapped by `dev --web` yet",
  "Debug adapter executables and servers: impossible, as a web extension host starts no process (only inline adapters)",
  "Remote browsers: not served. Both dev servers are plain HTTP on 127.0.0.1 and the pages' server asks no token, " +
    "so exposing them would publish your sources"
] as const;
