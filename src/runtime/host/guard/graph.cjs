// @ts-check
// The whole runtime as one set of loaded modules. All of it loads before a session takes anything over, so a module that
// is broken or partly written fails while the running session is untouched, and a session never reads a module from
// disk afterwards: it puts its own set back into `require`'s cache, which makes a rollback the very code that ran
"use strict";
const { readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { Script } = require("node:vm");

const RUNTIME = path.resolve(__dirname, "..", "..");
/** The bootstrap, which only a window reload replaces. */
const LOADER = path.join(RUNTIME, "loader.cjs");
/** Run by the web worker host, whose modules this host cannot load. */
const WEB = path.join(RUNTIME, "web") + path.sep;
/** A script of its own process, so only its syntax is checked here. */
const SCRIPTS = [path.join(RUNTIME, "native", "plugins", "sidecar.cjs")];
/** @param {string} file */
function isOwn(file) {
  return file.startsWith(RUNTIME + path.sep) && file !== LOADER;
}

/** @param {string} file */
function load(file) {
  const source = readFileSync(file, "utf8");
  if (SCRIPTS.includes(file)) {
    new Script(
      `(function () {${source}
})`,
      { filename: file }
    );
    return;
  }

  // Each module ends in what it exports, so one without it is cut short
  if (!source.includes("module.exports")) {
    throw new Error("exports nothing, so it is only partly written");
  }

  require(file);
}

/**
 * Loads every module of the runtime.
 * @returns {{ adopt(): void }} `adopt` makes `require` answer these very modules again
 * @throws An error whose stack is one line naming the broken module
 */
function loadGraph() {
  const files = readdirSync(RUNTIME, {
    recursive: true,
    encoding: "utf8"
  })
    .filter(name => name.endsWith(".cjs"))
    .map(name => path.join(RUNTIME, name))
    .filter(file => file !== LOADER && !file.startsWith(WEB));
  for (const file of files) {
    try {
      load(file);
    } catch (error) {
      const name = path.relative(RUNTIME, file).split(path.sep).join("/");
      const [message] = String(Object(error).message ?? error).split("\n");
      const line = `${name}: ${message}`;
      throw Object.assign(new Error(line), { stack: line });
    }
  }
  const modules = Object.entries(require.cache).filter(([file]) => isOwn(file));
  return {
    adopt() {
      for (const file of Object.keys(require.cache).filter(isOwn)) {
        delete require.cache[file];
      }

      Object.assign(require.cache, Object.fromEntries(modules));
    }
  };
}

module.exports = { loadGraph };
