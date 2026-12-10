// Servers, connections and datagram sockets end with their owner

import dgram from "node:dgram";
import net from "node:net";

import { note } from "#runtime/native/modules/tracked/note-handle.ts";
import type { Owner } from "#runtime/native/modules/tracked/process-handles.ts";
import type { OwnerOf } from "#runtime/native/modules/tracked/process-handles.ts";
import type { Patch } from "#runtime/native/modules/tracked/process-handles.ts";

/** Makes servers and sockets that a module opens close with it. */
export function patchSockets({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  /** The connections of each noted server. */
  const connections: WeakMap<object, Set<net.Socket>> = new WeakMap();

  function noteServer({ owner, server }: { owner: Owner; server: net.Server }) {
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
      if (owner && self instanceof net.Server) {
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
      if (owner && self instanceof net.Socket) {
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
      const socket = original.apply(self, args);
      const owner = ownerOf({
        isFrequent: false,
        below: patched
      });
      if (owner && socket instanceof dgram.Socket) {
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
