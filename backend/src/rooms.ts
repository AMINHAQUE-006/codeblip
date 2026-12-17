import { randomInt, randomUUID } from "node:crypto";
import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  writeFile,
  rename,
  rm,
} from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { authenticated } from "./auth.js";
import { HttpError, isDuplicate, nameField } from "./http.js";
import {
  environments,
  type Environment,
  IdeSession,
  Participant,
  Room,
  Workspace,
} from "./models.js";
import { ideApiUrl } from "./config.js";
import { provision } from "./workspaces.js";

const createBody = z
  .object({
    name: nameField,
    environment: z.enum(environments),
    requestId: z.uuid().optional(),
  })
  .strict();
const joinBody = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^(?:[A-Z2-7]{12}|[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4})$/,
        "Enter the 12-character room code.",
      )
      .transform((code) => code.replaceAll("-", "")),
  })
  .strict();

function generateCode() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return Array.from({ length: 12 }, () => alphabet[randomInt(32)]).join("");
}

type RoomRecord = InstanceType<typeof Room>;
const pendingSessions = new Map<string, Promise<void>>();
function summary(room: RoomRecord) {
  return {
    id: room.id,
    name: room.name,
    code: room.code.match(/.{4}/g)!.join("-"),
    environment: room.environment,
  };
}

async function ensureIdeSession(
  roomId: string,
  userId: string,
  workspacePath: string,
) {
  const key = `${roomId}:${userId}`;
  const pending = pendingSessions.get(key);
  if (pending) return pending;
  const task = (async () => {
    const sessionDir = path.join(workspacePath, ".codeblip");
    await mkdir(sessionDir, { recursive: true });
    if ((await lstat(sessionDir)).isSymbolicLink())
      throw new HttpError(400, "Invalid classroom session directory.");
    const destination = path.join(sessionDir, "session.json");
    try {
      const existing = JSON.parse(await readFile(destination, "utf8")) as {
        token?: string;
        apiUrl?: string;
        roomId?: string;
        userId?: string;
      };
      if (
        existing.roomId === roomId &&
        existing.userId === userId &&
        existing.apiUrl === ideApiUrl.href &&
        /^[a-f0-9]{64}$/.test(existing.token || "")
      ) {
        const digest = createHash("sha256")
          .update(existing.token!)
          .digest("hex");
        if (
          await IdeSession.exists({
            digest,
            roomId,
            userId,
            expiresAt: { $gt: new Date(Date.now() + 60 * 60 * 1000) },
          })
        )
          return;
      }
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOENT" &&
        !(error instanceof SyntaxError)
      )
        throw error;
    }
    const token = randomBytes(32).toString("hex");
    const digest = createHash("sha256").update(token).digest("hex");
    const temporary = path.join(sessionDir, `.session-${randomUUID()}`);
    try {
      await writeFile(
        temporary,
        JSON.stringify({ token, apiUrl: ideApiUrl.href, roomId, userId }),
        { flag: "wx", mode: 0o600 },
      );
      await IdeSession.create({
        digest,
        roomId,
        userId,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(temporary, destination);
          break;
        } catch (error) {
          if (
            attempt >= 3 ||
            !["EPERM", "EACCES", "EBUSY"].includes(
              (error as NodeJS.ErrnoException).code || "",
            )
          )
            throw error;
          await new Promise((resolve) =>
            setTimeout(resolve, 50 * (attempt + 1)),
          );
        }
      }
    } catch (error) {
      await IdeSession.deleteOne({ digest });
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
  })();
  pendingSessions.set(key, task);
  try {
    await task;
  } finally {
    pendingSessions.delete(key);
  }
}

async function completeEntry(room: RoomRecord, userId: string) {
  const roomId = room._id.toString();
  const environment = room.environment as Environment;
  const { workspacePath } = await provision(
    roomId,
    userId,
    environment,
  );
  const key = { roomId, userId };
  await Workspace.updateOne(
    key,
    { $set: { environment, workspacePath } },
    { upsert: true, runValidators: true },
  );
  const roomRole = room.ownerId.toString() === userId ? "owner" : "participant";
  await Participant.updateOne(
    key,
    { $setOnInsert: { roomRole } },
    { upsert: true, runValidators: true },
  );
  await ensureIdeSession(roomId, userId, workspacePath);
  return { room: summary(room), roomRole, editorPath: `/classroom/${roomId}/editor` };
}

async function createOrResume(
  ownerId: string,
  name: string,
  environment: Environment,
  requestId: string,
) {
  const key = { ownerId, requestId };
  for (let tries = 0; tries < 4; tries++) {
    try {
      const room = await Room.findOneAndUpdate(
        key,
        {
          $setOnInsert: { name, environment, code: generateCode() },
        },
        { upsert: true, new: true, runValidators: true },
      );
      if (room.name !== name || room.environment !== environment) {
        throw new HttpError(
          409,
          "This creation request already belongs to another room.",
        );
      }
      return room;
    } catch (error) {
      if (!isDuplicate(error)) throw error;
    }
  }
  throw new HttpError(503, "Please try creating the room again.");
}

export const rooms = Router();
rooms.use(authenticated);
rooms.post("/", async (req, res) => {
  const {
    name,
    environment,
    requestId = randomUUID(),
  } = createBody.parse(req.body);
  const room = await createOrResume(
    res.locals.user.id,
    name,
    environment,
    requestId,
  );
  res.status(201).json(await completeEntry(room, res.locals.user.id));
});
rooms.post("/join", async (req, res) => {
  const { code } = joinBody.parse(req.body);
  const room = await Room.findOne({ code });
  if (!room)
    throw new HttpError(404, "Room not found. Check the code and try again.");
  res.json(await completeEntry(room, res.locals.user.id));
});
rooms.get("/", async (_req, res) => {
  const memberships = await Participant.find({ userId: res.locals.user.id })
    .sort({ joinedAt: -1 })
    .lean();
  const records = await Room.find({
    _id: { $in: memberships.map((m) => m.roomId) },
  });
  const byId = new Map(records.map((r) => [r._id.toString(), r]));
  res.json({
    rooms: memberships.flatMap((m) => {
      const room = byId.get(m.roomId.toString());
      return room ? [{ ...summary(room), roomRole: m.roomRole }] : [];
    }),
  });
});
rooms.post("/:id/open", async (req, res) => {
  z.object({}).strict().parse(req.body);
  const id = z
    .string()
    .regex(/^[a-f0-9]{24}$/, "Invalid room ID.")
    .parse(req.params.id);
  const userId = res.locals.user.id;
  if (!(await Participant.exists({ roomId: id, userId })))
    throw new HttpError(403, "Join this room with its code first.");
  const room = await Room.findById(id);
  if (!room) throw new HttpError(404, "Room not found.");
  res.json(await completeEntry(room, userId));
});
