import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Types } from "mongoose";
import { production } from "./config.js";
import { HttpError, nameField, emailField, isDuplicate } from "./http.js";
import { User, Session } from "./models.js";

const derive = promisify(scrypt);
const cookieName = "codeblip_session";
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: production, path: "/" };
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const login = z.object({ email: emailField, password: z.string().min(1).max(128) }).strict();
const signup = login.extend({
  name: nameField, password: z.string().min(8, "Use at least 8 characters.").max(128),
});
export const devEmails = ["admin@codeblip.com", "student@codeblip.com"];

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64) as Buffer;
  return salt + ":" + key.toString("hex");
}

async function verifyPassword(password: string, hash: string) {
  const [salt, expected] = hash.split(":");
  const key = await derive(password, salt, 64) as Buffer;
  return timingSafeEqual(key, Buffer.from(expected, "hex"));
}

function sessionDigest(req: { headers: { cookie?: string } }) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)codeblip_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? digest(token) : undefined;
}

function publicUser(user: { _id: Types.ObjectId; name: string; email: string; role: string }) {
  return { id: user._id.toString(), name: user.name, email: user.email, role: user.role };
}

async function setSession(req: Request, res: Response, userId: Types.ObjectId) {
  const token = randomBytes(32).toString("hex");
  await Session.create({ digest: digest(token), userId, expiresAt: new Date(Date.now() + sessionMs) });
  const previous = sessionDigest(req);
  if (previous) await Session.deleteOne({ digest: previous });
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionMs });
}

export async function authenticated(req: Request, res: Response, next: NextFunction) {
  res.locals.user = await websiteUser(req.headers.cookie);
  next();
}

export async function websiteUser(cookie: string | undefined) {
  const value = sessionDigest({ headers: { cookie } });
  if (value) {
    const session = await Session.findOne({ digest: value, expiresAt: { $gt: new Date() } }).lean();
    if (session) {
      const user = await User.findOne({ _id: session.userId, ...(production && { developmentOnly: { $ne: true } }) }).lean();
      if (user) {
        return publicUser(user);
      }
    }
  }
  throw new HttpError(401, "Log in to access your classroom.");
}

export const auth = Router();
auth.post("/signup", async (req, res) => {
  const { name, email, password } = signup.parse(req.body);
  if (devEmails.includes(email)) throw new HttpError(409, "This email is reserved for a development account.");
  let user;
  try {
    user = await User.create({ name, email, passwordHash: await hashPassword(password) });
  } catch (error) {
    if (isDuplicate(error)) throw new HttpError(409, "An account already uses this email.");
    throw error;
  }
  await setSession(req, res, user._id);
  res.status(201).json({ user: publicUser(user) });
});
auth.post("/login", async (req, res) => {
  const { email, password } = login.parse(req.body);
  const user = await User.findOne({ email }).select("+passwordHash +developmentOnly");
  if (!user || (production && user.developmentOnly) || !(await verifyPassword(password, user.passwordHash))) {
    throw new HttpError(401, "The email or password is incorrect.");
  }
  await setSession(req, res, user._id);
  res.json({ user: publicUser(user) });
});
auth.get("/me", authenticated, (_req, res) => { res.json({ user: res.locals.user }); });
auth.post("/logout", async (req, res) => {
  z.object({}).strict().parse(req.body);
  const value = sessionDigest(req);
  if (value) await Session.deleteOne({ digest: value });
  res.clearCookie(cookieName, cookieOptions).sendStatus(204);
});
