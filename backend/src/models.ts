import mongoose, { Schema } from "mongoose";
import { mongoUri } from "./config.js";

export const environments = ["html-css-js", "nodejs", "react"] as const;
export type Environment = (typeof environments)[number];
const environment = {
  type: String,
  enum: environments,
  required: true,
} as const;
const ref = (model: string) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required: true as const,
});

const user = new Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 80 },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      required: true,
      unique: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["admin", "student"],
      default: "student",
      required: true,
    },
    developmentOnly: { type: Boolean, default: false, select: false },
  },
  { timestamps: true },
);

const room = new Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 80 },
    code: {
      type: String,
      required: true,
      unique: true,
      match: /^[A-Z2-7]{12}$/,
    },
    environment,
    ownerId: ref("User"),
    requestId: { type: String, required: true },
  },
  { timestamps: true },
);
room.index({ ownerId: 1, requestId: 1 }, { unique: true });

const participant = new Schema({
  roomId: ref("Room"),
  userId: ref("User"),
  roomRole: { type: String, enum: ["owner", "participant"], required: true },
  joinedAt: { type: Date, required: true, default: Date.now },
});
participant.index({ roomId: 1, userId: 1 }, { unique: true });
participant.index({ userId: 1, joinedAt: -1 });

const workspace = new Schema(
  {
    roomId: ref("Room"),
    userId: ref("User"),
    environment,
    workspacePath: { type: String, required: true },
  },
  { timestamps: true },
);
workspace.index({ roomId: 1, userId: 1 }, { unique: true });

const session = new Schema({
  digest: { type: String, required: true, unique: true },
  userId: ref("User"),
  expiresAt: { type: Date, required: true, expires: 0 },
});

const ideSession = new Schema({
  digest: { type: String, required: true, unique: true },
  roomId: ref("Room"),
  userId: ref("User"),
  expiresAt: { type: Date, required: true, expires: 0 },
});

const announcement = new Schema({
  roomId: ref("Room"),
  authorId: ref("User"),
  text: { type: String, required: true, maxlength: 2000 },
  createdAt: { type: Date, default: Date.now, required: true },
});
announcement.index({ roomId: 1, createdAt: -1 });

export const User = mongoose.model("User", user);
export const Room = mongoose.model("Room", room);
export const Participant = mongoose.model("RoomParticipant", participant);
export const Workspace = mongoose.model("Workspace", workspace);
export const Session = mongoose.model("Session", session);
export const IdeSession = mongoose.model("IdeSession", ideSession);
export const Announcement = mongoose.model("Announcement", announcement);

export async function connectDatabase() {
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([
    User.init(),
    Room.init(),
    Participant.init(),
    Workspace.init(),
    Session.init(),
    IdeSession.init(),
    Announcement.init(),
  ]);
}
