import { io, type Socket } from "socket.io-client";
import type { Session } from "./apiClient";

export class SocketClient {
  readonly socket: Socket;
  constructor(session: Session, onEvent: (event: string, data?: any) => void) {
    this.socket = io(session.apiUrl, {
      path: "/api/ide/socket.io",
      transports: ["websocket"],
      auth: { token: session.token },
      reconnection: true,
    });
    this.socket.on("connect", () => onEvent("connect"));
    this.socket.on("disconnect", () => onEvent("disconnect"));
    this.socket.on("connect_error", (error) => onEvent("error", error.message));
    for (const event of [
      "presenceChanged",
      "membershipChanged",
      "announcement",
      "workspaceChanged",
    ])
      this.socket.on(event, (data) => onEvent(event, data));
  }
  dispose() {
    this.socket.disconnect();
  }
}
