import { watch, type FSWatcher } from "node:fs";
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { ideIdentity } from "./ide.js";
import { Workspace } from "./models.js";

const servers: Server[] = [];
const presence = new Map<string, number>();
const watchers = new Map<string, FSWatcher>();
const key = (roomId: string, userId: string) => `${roomId}:${userId}`;
export const isOnline = (roomId: string, userId: string) =>
  (presence.get(key(roomId, userId)) || 0) > 0;
export const emitRoom = (roomId: string, event: string, data: unknown) => {
  for (const io of servers) io.to(`room:${roomId}`).emit(event, data);
};
export function disconnectMember(roomId: string, userId: string) {
  for (const io of servers)
    for (const socket of io.sockets.sockets.values()) {
      const identity = socket.data.identity as
        | { roomId: string; userId: string }
        | undefined;
      if (identity?.roomId === roomId && identity.userId === userId)
        socket.disconnect(true);
    }
}

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, {
    path: "/api/ide/socket.io",
    cors: { origin: false },
    transports: ["websocket"],
  });
  servers.push(io);
  io.use(async (socket, next) => {
    try {
      const identity = await ideIdentity(socket.handshake.auth.token);
      if (!identity)
        return next(
          new Error("IDE session expired. Reopen the room from CodeBlip."),
        );
      socket.data.identity = identity;
      next();
    } catch {
      next(new Error("Unable to authenticate the IDE session."));
    }
  });
  io.on("connection", async (socket) => {
    const { roomId, userId } = socket.data.identity as NonNullable<
      Awaited<ReturnType<typeof ideIdentity>>
    >;
    const member = key(roomId, userId);
    socket.join(`room:${roomId}`);
    presence.set(member, (presence.get(member) || 0) + 1);
    emitRoom(roomId, "presenceChanged", { userId, online: true });
    try {
      if (!watchers.has(member)) {
        const workspace = await Workspace.findOne({ roomId, userId }).lean();
        if (workspace) {
          const watcher = watch(
            workspace.workspacePath,
            { recursive: true },
            (_event, filename) => {
              const name = filename?.toString().replaceAll("\\", "/");
              if (
                !name ||
                name.startsWith(".codeblip/") ||
                name
                  .split("/")
                  .some((part) => part === ".git" || part === "node_modules")
              )
                return;
              emitRoom(roomId, "workspaceChanged", {
                userId,
                path: name,
                action: "change",
              });
            },
          );
          watcher.on("error", () => {
            watchers.delete(member);
            watcher.close();
          });
          watchers.set(member, watcher);
        }
      }
    } catch {
      /* Presence still works if filesystem notifications are unavailable. */
    }
    const validation = setInterval(async () => {
      if (!(await ideIdentity(socket.handshake.auth.token)))
        socket.disconnect(true);
    }, 60_000);
    socket.on("disconnect", () => {
      clearInterval(validation);
      const count = (presence.get(member) || 1) - 1;
      if (count > 0) presence.set(member, count);
      else {
        presence.delete(member);
        watchers.get(member)?.close();
        watchers.delete(member);
      }
      emitRoom(roomId, "presenceChanged", { userId, online: count > 0 });
    });
  });
  return io;
}
