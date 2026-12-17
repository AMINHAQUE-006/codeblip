import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { websiteUser } from "./auth.js";
import { ideIdentity } from "./ide.js";
import { membership } from "./workspace-access.js";
import { appOrigins } from "./config.js";

const servers = new Set<Server>();
const key = (roomId: string, userId: string) => roomId + ":" + userId;
const presence = new Map<string, number>();
export const isOnline = (roomId: string, userId: string) => presence.has(key(roomId, userId));
export function emitRoom(roomId: string, event: string, data: unknown) {
  for (const io of servers) io.to("room:" + roomId).emit(event, data);
}
export function emitWorkspace(roomId: string, userId: string, data: unknown) {
  for (const io of servers) io.to(key(roomId, userId)).to("owner:" + roomId).emit("workspaceChanged", data);
}
export function disconnectMember(roomId: string, userId: string) {
  for (const io of servers) io.in(key(roomId, userId)).disconnectSockets(true);
}

async function identify(socket: Socket) {
  if (socket.handshake.auth.token) return ideIdentity(socket.handshake.auth.token);
  const user = await websiteUser(socket.request.headers.cookie);
  return membership(String(socket.handshake.auth.roomId), user.id);
}

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, {
    path: "/api/ide/socket.io", transports: ["websocket", "polling"],
    allowRequest: (req, accept) => accept(null, !req.headers.origin || appOrigins.has(req.headers.origin)),
  });
  servers.add(io);
  io.use(async (socket, next) => {
    try {
      const identity = await identify(socket);
      if (!identity) throw new Error();
      socket.data.identity = identity;
      next();
    } catch { next(new Error("Session expired or room access denied.")); }
  });
  io.on("connection", socket => {
    const { roomId, userId, role } = socket.data.identity;
    const member = key(roomId, userId);
    socket.join(["room:" + roomId, member]);
    if (role === "owner") socket.join("owner:" + roomId);
    presence.set(member, (presence.get(member) ?? 0) + 1);
    emitRoom(roomId, "presenceChanged", { userId, online: true });
    const validation = setInterval(() => {
      void identify(socket).then(identity => {
        if (!identity || identity.role !== role) socket.disconnect(true);
      }).catch(() => socket.disconnect(true));
    }, 15000);
    socket.once("disconnect", () => {
      clearInterval(validation);
      const count = (presence.get(member) ?? 1) - 1;
      if (count) presence.set(member, count);
      else presence.delete(member);
      emitRoom(roomId, "presenceChanged", { userId, online: count > 0 });
    });
  });
  return io;
}
