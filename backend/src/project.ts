import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { visibleName } from "./workspace-access.js";
import { HttpError } from "./http.js";

export async function projectFiles(root: string) {
  const files: Record<string, string> = Object.create(null);
  let bytes = 0, count = 0;
  async function scan(directory: string, prefix: string) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (!visibleName(item.name) || item.isSymbolicLink()) continue;
      const name = prefix + item.name, absolute = path.join(directory, item.name);
      if (++count > 1000 || name.length > 500) throw new HttpError(413, "Project exceeds the preview file limit.");
      if (item.isDirectory()) { await scan(absolute, name + "/"); continue; }
      if (!item.isFile()) continue;
      const info = await stat(absolute);
      if (info.nlink > 1) continue;
      if (info.size > 700000) throw new HttpError(413, "Project contains a file over 700 KB.");
      bytes += info.size;
      if (bytes > 3000000) throw new HttpError(413, "Project exceeds the 3 MB execution limit.");
      const data = await readFile(absolute);
      if (!data.includes(0)) files[name] = data.toString("utf8");
    }
  }
  await scan(root, "");
  return files;
}
