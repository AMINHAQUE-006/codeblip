import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import path from "node:path";
import { ideRoot, ideUrl, templateRoot, workspaceRoot } from "./config.js";
import { environments, type Environment } from "./models.js";

async function safeDirectory(directory: string, root: string) {
  try {
    const info = await lstat(directory);
    const actual = await realpath(directory);
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      !actual.startsWith(root + path.sep)
    ) {
      throw new Error("Unexpected workspace directory.");
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function provision(
  roomId: string,
  userId: string,
  environment: Environment,
) {
  if (
    ![roomId, userId].every((id) => /^[a-f0-9]{24}$/.test(id)) ||
    !environments.includes(environment)
  ) {
    throw new Error("Invalid workspace identifiers.");
  }
  await mkdir(workspaceRoot, { recursive: true });
  const root = await realpath(workspaceRoot);
  const parent = path.join(root, roomId);
  await mkdir(parent, { recursive: true });
  await safeDirectory(parent, root);
  const directory = path.join(parent, userId);
  if (!(await safeDirectory(directory, root))) {
    // Publish a fully copied template in one rename. Rejoins never copy into an existing tree.
    const staging = await mkdtemp(path.join(parent, ".new-"));
    try {
      const prepared = path.join(staging, "workspace");
      await cp(path.join(templateRoot, environment), prepared, {
        recursive: true,
        force: false,
        errorOnExist: true,
      });
      try {
        await rename(prepared, directory);
      } catch (error) {
        // Another simultaneous join may already have published the directory.
        if (!(await safeDirectory(directory, root))) throw error;
      }
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
  const url = new URL(ideUrl);
  const editorPath = path.posix.join(
    ideRoot.replaceAll("\\", "/"),
    roomId,
    userId,
  );
  url.searchParams.set("folder", editorPath);
  return { workspacePath: directory, ideUrl: url.href };
}
