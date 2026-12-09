// Servers, connections and datagram sockets end with their owner

import dgram from "node:dgram";
import net from "node:net";

import { note } from "./note-handle.ts";
import type { Owner } from "./process-handles.ts";
import type { OwnerOf } from "./process-handles.ts";
import type { Patch } from "./process-handles.ts";

/**
 *
 */
export function patchSockets({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  /** The connections of each noted server. */
  const connections: WeakMap<object, Set<net.Socket>> = new WeakMap();

  function noteServer({ owner, server }: { owner: Owner; server: any }) {
    const open = connections.get(server) ?? new Set();
    if (!connections.has(server)) {
      connections.set(server, open);
      server.on("connection", (socket: net.Socket) => {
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
      const socket = original.apply(self, args) as dgram.Socket;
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
