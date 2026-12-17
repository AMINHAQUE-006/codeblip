import { membership, workspace, visibleName, type Identity } from "./workspace-access.js";
import { authenticated } from "./auth.js";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rmdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  Announcement,
  IdeSession,
  Participant,
  Room,
  User,

} from "./models.js";
import { HttpError } from "./http.js";
import { disconnectMember, emitRoom, emitWorkspace, isOnline } from "./realtime.js";

const id = z.string().regex(/^[a-f0-9]{24}$/);
const relative = z
  .string()
  .max(500)
  .refine(
    (value) =>
      value.length > 0 &&
      !value.includes("\\") &&
      !value.startsWith("/") &&
      value
        .split("/")
        .every(visibleName),
    "Invalid file path.",
  );
const fileBody = z
  .object({
    userId: id,
    path: relative,
    content: z.string().max(700_000),
    version: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
const target = z.object({ userId: id, path: relative }).strict();
const hash = (content: Buffer) =>
  createHash("sha256").update(content).digest("hex");

export async function ideIdentity(token: unknown) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
  const digest = createHash("sha256").update(token).digest("hex");
  const session = await IdeSession.findOne({
    digest,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!session) return null;
  const roomId = session.roomId.toString(),
    userId = session.userId.toString();
  return membership(roomId, userId);
}

async function safePath(root: string, name: string, mustExist = true) {
  const parts = name.split("/");
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    try {
      const info = await lstat(current);
      if (
        info.isSymbolicLink() || (info.isFile() && info.nlink > 1) ||
        (!info.isDirectory() && i < parts.length - 1)
      )
        throw new HttpError(400, "Linked paths are unavailable.");
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code === "ENOENT" &&
        (!mustExist || i === parts.length - 1)
      )
        continue;
      throw error;
    }
  }
  return current;
}

async function currentVersion(file: string) {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > 700_000) throw new HttpError(400, "Expected an editable file.");
    return hash(await readFile(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function requireOwner(identity: Identity) {
  if (identity.role !== "owner")
    throw new HttpError(403, "Only the room owner can do that.");
}

import { runNode } from "./node-runner.js";
import { projectFiles } from "./project.js";

export const legacyIde = Router();
export const ide = Router({ mergeParams: true });
legacyIde.use(async (req, res, next) => {
  try {
    const identity = await ideIdentity(
      req.get("authorization")?.replace(/^Bearer /, ""),
    );
    if (!identity)
      throw new HttpError(
        401,
        "Reopen this room from CodeBlip to renew the IDE session.",
      );
    res.locals.ide = identity;
    next();
  } catch (error) {
    next(error);
  }
});

export const webIde = Router({ mergeParams: true });
webIde.use(authenticated, async (req, res, next) => {
  res.locals.ide = await membership(id.parse(req.params.roomId), res.locals.user.id);
  next();
});
webIde.use(ide);
legacyIde.use(ide);

// Compare versions and commit filesystem mutations in order in the single API process.
const pending = new Map<string, Promise<void>>();
function mutation(handler: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    const { roomId } = res.locals.ide as Identity;
    const previous = pending.get(roomId) ?? Promise.resolve();
    const operation = previous.then(async () => {
      const identity = res.locals.ide as Identity;
      res.locals.ide = await membership(roomId, identity.userId);
      await handler(req, res, next);
    });
    const tail = operation.catch(() => {});
    pending.set(roomId, tail);
    try { await operation; } finally { if (pending.get(roomId) === tail) pending.delete(roomId); }
  };
}

ide.get("/context", async (_req, res) => {
  const identity = res.locals.ide as Identity;
  const people = await Participant.find({ roomId: identity.roomId }).lean();
  const users = await User.find({
    _id: { $in: people.map((p) => p.userId) },
  }).lean();
  const names = new Map(users.map((u) => [u._id.toString(), u.name]));
  res.json({
    room: {
      id: identity.roomId,
      name: identity.room.name,
      environment: identity.room.environment,
      code: identity.role === "owner" ? identity.room.code : undefined,
    },
    userId: identity.userId,
    role: identity.role,
    participants: people.map((p) => ({
      id: p.userId.toString(),
      name: names.get(p.userId.toString()) || "Participant",
      role: p.roomRole,
      online: isOnline(identity.roomId, p.userId.toString()),
    })),
  });
});

ide.get("/announcements", async (_req, res) => {
  const identity = res.locals.ide as Identity;
  const entries = await Announcement.find({ roomId: identity.roomId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  res.json({
    announcements: entries.map((a) => ({
      id: a._id.toString(),
      text: a.text,
      createdAt: a.createdAt,
    })),
  });
});
ide.post("/announcements", async (req, res) => {
  const identity = res.locals.ide as Identity;
  requireOwner(identity);
  const { text } = z
    .object({ text: z.string().trim().min(1).max(2000) })
    .strict()
    .parse(req.body);
  const entry = await Announcement.create({
    roomId: identity.roomId,
    authorId: identity.userId,
    text,
  });
  emitRoom(identity.roomId, "announcement", {
    id: entry.id,
    text,
    createdAt: entry.createdAt,
  });
  res.status(201).json({ id: entry.id });
});

ide.get("/project", async (req,res) => {
  const userId = id.parse(req.query.userId);
  res.json({files:await projectFiles(await workspace(res.locals.ide, userId))});
});
ide.post("/run", async (req,res) => {
  const {userId} = z.object({userId:id}).strict().parse(req.body);
  const root = await workspace(res.locals.ide,userId);
  res.json(await runNode(await projectFiles(root)));
});
ide.get("/tree", async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name } = z
    .object({ userId: id, path: relative.optional() })
    .parse(req.query);
  const root = await workspace(identity, userId);
  const folder = name ? await safePath(root, name) : root;
  if (!(await stat(folder)).isDirectory())
    throw new HttpError(400, "Expected a folder.");
  const entries = await readdir(folder, { withFileTypes: true });
  res.json({
    entries: entries
      .filter((e) => visibleName(e.name) && (e.isDirectory() || e.isFile()))
      .map((e) => ({
        name: e.name,
        type: e.isDirectory() ? "directory" : "file",
      })),
  });
});
ide.get("/file", async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name } = target.parse(req.query);
  const file = await safePath(await workspace(identity, userId), name);
  const info = await stat(file);
  if (info.size > 700_000) throw new HttpError(413, "File is too large.");
  if (!info.isFile())
    throw new HttpError(400, "Expected a file.");
  const content = await readFile(file);
  if (content.length > 700_000)
    throw new HttpError(413, "File is too large for classroom editing.");
  if (content.includes(0))
    throw new HttpError(
      415,
      "Binary files are unavailable in the classroom editor.",
    );
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    throw new HttpError(415, "Only UTF-8 text files are supported.");
  }
  res.json({ content: text, version: hash(content) });
});
ide.put("/file", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name, content, version } = fileBody.parse(req.body);
  if (!version)
    throw new HttpError(428, "Read the file version before saving.");
  const file = await safePath(await workspace(identity, userId), name);
  if ((await currentVersion(file)) !== version)
    throw new HttpError(
      409,
      "This file changed since it was opened. Review the latest version before saving.",
    );
  const data = Buffer.from(content, "utf8");
  if (data.length > 700_000)
    throw new HttpError(413, "File is too large for classroom editing.");
  const temp = path.join(path.dirname(file), ".codeblip-" + randomUUID());
  try {
    await writeFile(temp, data, { flag: "wx", mode: 0o600 });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
  emitWorkspace(identity.roomId, userId, {
    userId,
    path: name,
    action: "change",
  });
  res.json({ version: hash(data) });
}));
ide.post("/file", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name, content } = fileBody.parse(req.body);
  if (Buffer.byteLength(content, "utf8") > 700_000)
    throw new HttpError(413, "File is too large for classroom editing.");
  const file = await safePath(await workspace(identity, userId), name, false);
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(file, content, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new HttpError(409, "A file already exists there.");
    throw error;
  }
  emitWorkspace(identity.roomId, userId, {
    userId,
    path: name,
    action: "create",
  });
  res.status(201).json({ version: hash(Buffer.from(content)) });
}));
ide.delete("/file", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const {
    userId,
    path: name,
    version,
  } = fileBody
    .pick({ userId: true, path: true, version: true })
    .required()
    .parse(req.body);
  const file = await safePath(await workspace(identity, userId), name);
  if ((await currentVersion(file)) !== version)
    throw new HttpError(409, "This file changed since it was opened.");
  await rm(file);
  emitWorkspace(identity.roomId, userId, {
    userId,
    path: name,
    action: "delete",
  });
  res.sendStatus(204);
}));
ide.post("/rename", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const {
    userId,
    path: name,
    newPath,
    version,
  } = target
    .extend({ newPath: relative, version: z.string().regex(/^[a-f0-9]{64}$/).optional() })
    .parse(req.body);
  const root = await workspace(identity, userId);
  const source = await safePath(root, name),
    destination = await safePath(root, newPath, false);
  if (!(await stat(source)).isDirectory() && (await currentVersion(source)) !== version)
    throw new HttpError(409, "This file changed since it was opened.");
  if (await lstat(destination).then(() => true, e => { if (e.code === "ENOENT") return false; throw e; }))
    throw new HttpError(409, "The destination already exists.");
  await mkdir(path.dirname(destination), { recursive: true });
  await rename(source, destination);
  emitWorkspace(identity.roomId, userId, {
    userId,
    path: name,
    newPath,
    action: "rename",
  });
  res.sendStatus(204);
}));
ide.post("/folder", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name } = target.parse(req.body);
  const directory = await safePath(await workspace(identity, userId), name, false);
  await mkdir(directory);
  emitWorkspace(identity.roomId, userId, { userId, path: name, action: "create" });
  res.sendStatus(201);
}));
ide.delete("/folder", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  const { userId, path: name } = target.parse(req.body);
  await rmdir(await safePath(await workspace(identity, userId), name));
  emitWorkspace(identity.roomId, userId, { userId, path: name, action: "delete" });
  res.sendStatus(204);
}));
ide.post("/push", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  requireOwner(identity);
  const {
    userIds,
    path: name,
    content,
  } = z
    .object({
      userIds: z.array(id).min(1).max(100),
      path: relative,
      content: z.string().max(700_000),
    })
    .strict()
    .parse(req.body);
  if (Buffer.byteLength(content, "utf8") > 700_000)
    throw new HttpError(413, "File is too large for classroom editing.");
  const results = [];
  for (const userId of [...new Set(userIds)]) {
    const file = await safePath(await workspace(identity, userId), name, false);
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(file, content, { flag: "wx" });
      results.push({ userId, status: "created" });
      emitWorkspace(identity.roomId, userId, {
        userId,
        path: name,
        action: "create",
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        results.push({ userId, status: "exists" });
      else throw error;
    }
  }
  res.json({ results });
}));
ide.post("/leave", mutation(async (req, res) => {
  const identity = res.locals.ide as Identity;
  if (identity.role === "owner")
    throw new HttpError(403, "The room owner cannot leave the room.");
  await Participant.deleteOne({
    roomId: identity.roomId,
    userId: identity.userId,
  });
  await IdeSession.deleteMany({
    roomId: identity.roomId,
    userId: identity.userId,
  });
  disconnectMember(identity.roomId, identity.userId);
  emitRoom(identity.roomId, "membershipChanged", {});
  res.sendStatus(204);
}));
