import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
dotenv.config({ path: path.join(projectRoot, "backend/.env"), quiet: true });

export const mongoUri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/codeblip";
export const port = Number(process.env.PORT || 5000);
export const ideBindAddress = process.env.IDE_BIND_ADDRESS;
export const production = process.env.NODE_ENV === "production";
export const workspaceRoot = path.resolve(projectRoot, process.env.WORKSPACE_ROOT || "workspaces");
export const templateRoot = path.join(projectRoot, "templates");
export const ideRoot = process.env.IDE_WORKSPACE_ROOT || workspaceRoot;
export const ideUrl = new URL(process.env.IDE_URL || "http://127.0.0.1:8080");
export const ideApiUrl = new URL(process.env.IDE_API_URL || `http://127.0.0.1:${port}`);

if (!["127.0.0.1", "localhost", "[::1]"].includes(ideUrl.hostname) ||
    !["http:", "https:"].includes(ideUrl.protocol) || ideUrl.username || ideUrl.password) {
  throw new Error("IDE_URL must be a loopback HTTP or HTTPS URL.");
}
if (!path.isAbsolute(ideRoot) && !path.posix.isAbsolute(ideRoot)) {
  throw new Error("IDE_WORKSPACE_ROOT must be an absolute directory.");
}
export const appOrigins = new Set([
  process.env.APP_ORIGIN || "http://localhost:3000",
  "http://127.0.0.1:3000",
]);
