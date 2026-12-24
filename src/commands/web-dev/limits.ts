/** What `dev --web` cannot do, said as it starts. */
export const WEB_LIMITS = [
  "Contributions and their `package.nls` translations swap, unverified (this host cannot see companions), in the default profile only",
  "Node builtins other than `events` and `path`: an import of one fails with its name (a web worker has no files, processes or sockets)",
  "`chrome.downloads` and `devicePage`: not in a web worker, which has no Downloads folder and cannot listen on a port",
  "A request whose body is a stream or over 8 MiB is not handed to the next version",
  "Each dependency is bundled alone, so two that share a third get a copy each",
  "A stack trace names the source file but the line of the compiled code, whose source map leads to the source's",
  "A changed worker or server restarts every entrypoint; language servers must be web workers",
  "TypeScript server plugins load into desktop VS Code's tsserver; a browser-hosted VS Code is untested",
  "Debug adapter executables and servers: impossible, as a web extension host starts no process (only inline adapters)",
  "Remote browsers: nothing listens beyond 127.0.0.1, and the pages' server asks no token; reach both ports only " +
    "through an authenticated tunnel such as `ssh -L`"
] as const;
