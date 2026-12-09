// @ts-check
// Servers, connections and datagram sockets end with their owner
"use strict";
const dgram = require("node:dgram");
const net = require("node:net");
const { note } = require("./note-handle.cjs");

/** @typedef {import("./process-handles.cjs").Owner} Owner */
/** @typedef {import("./process-handles.cjs").OwnerOf} OwnerOf */
/** @typedef {import("./process-handles.cjs").Patch} Patch */

/** @param {{ patch: Patch, ownerOf: OwnerOf }} parts */
function patchSockets({ patch, ownerOf }) {
  /** The connections of each noted server. @type {WeakMap<object, Set<net.Socket>>} */
  const connections = new WeakMap();

  /** @param {{ owner: Owner, server: any }} parts */
  function noteServer({ owner, server }) {
    const open = connections.get(server) ?? new Set();
    if (!connections.has(server)) {
      connections.set(server, open);
      server.on("connection", (/** @type {net.Socket} */ socket) => {
        open.add(socket);
        socket.once("close", () => open.delete(socket));
      });
    }

    server.once("close", () => owner.forget(server));
    note({
      owner,
      handle: server,
      isResource: true,
      end() {
        for (const socket of open) {
          socket.destroy();
        }
        server.close();
      }
    });
  }

  patch({
    target: net.Server.prototype,
    name: "listen",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (owner) {
        noteServer({
          owner,
          server: self
        });
      }

      return original.apply(self, args);
    }
  });
  patch({
    target: net.Socket.prototype,
    name: "connect",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (owner) {
        self.once("close", () => owner.forget(self));
        note({
          owner,
          handle: self,
          isResource: true,
          end: () => self.destroy()
        });
      }

      return original.apply(self, args);
    }
  });
  patch({
    target: dgram,
    name: "createSocket",
    around({ original, self, args, patched }) {
      const socket = /** @type {dgram.Socket} */ (original.apply(self, args));
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (owner) {
        socket.once("close", () => owner.forget(socket));
        note({
          owner,
          handle: socket,
          end: () => socket.close()
        });
      }

      return socket;
    }
  });
}

module.exports = { patchSockets };
