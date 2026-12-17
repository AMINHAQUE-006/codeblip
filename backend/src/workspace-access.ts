import path from "node:path";
import { lstat, realpath } from "node:fs/promises";
import { Participant, Room, Workspace } from "./models.js";
import { workspaceRoot } from "./config.js";
import { HttpError } from "./http.js";

export async function membership(roomId: string, userId: string) {
  if (!/^[a-f0-9]{24}$/.test(roomId)) throw new HttpError(400, "Invalid room ID.");
  const [member, room] = await Promise.all([
    Participant.findOne({ roomId, userId }).lean(), Room.findById(roomId).lean(),
  ]);
  if (!member || !room) throw new HttpError(403, "Join this room before opening its workspace.");
  const role = member.roomRole === "owner" && room.ownerId.toString() === userId ? "owner" : "participant";
  return { roomId, userId, role, room };
}
export type Identity = Awaited<ReturnType<typeof membership>>;

export async function workspace(identity: Identity, userId: string) {
  if (userId !== identity.userId && identity.role !== "owner") throw new HttpError(403, "Only the room owner can access participant files.");
  const key = { roomId: identity.roomId, userId };
  if (!(await Participant.exists(key))) throw new HttpError(404, "Participant not found.");
  const record = await Workspace.findOne(key).lean();
  if (!record) throw new HttpError(404, "Workspace not found.");
  const base = await realpath(workspaceRoot);
  const expected = path.join(base, identity.roomId, userId);
  if (await realpath(record.workspacePath) !== expected || (await lstat(path.dirname(expected))).isSymbolicLink() || (await lstat(expected)).isSymbolicLink())
    throw new HttpError(403, "Invalid workspace directory.");
  return expected;
}

export function visibleName(part: string) {
  return part.length > 0 && part.length <= 240 && part !== "." && part !== ".." &&
    !/[<>:"|?*\\/\x00-\x1f~]/.test(part) && !/[. ]$/.test(part) &&
    !/^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(part) &&
    !/^(\.codeblip.*|\.git|\.ssh|\.aws|\.npmrc|\.yarnrc.*|\.env(?:\..*)?|node_modules|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519))$/i.test(part);
}
