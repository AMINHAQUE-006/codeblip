import * as vscode from "vscode";
import { ApiClient, ApiError, type Entry } from "./apiClient";

export function remoteUri(userId: string, filePath: string) {
  return vscode.Uri.from({
    scheme: "codeblip",
    authority: userId,
    path: "/" + filePath,
  });
}
export function remoteTarget(uri: vscode.Uri) {
  return { userId: uri.authority, path: decodeURIComponent(uri.path.slice(1)) };
}

export class RemoteFiles implements vscode.FileSystemProvider {
  private readonly events = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.events.event;
  private readonly versions = new Map<string, string>();
  constructor(private readonly api: ApiClient) {}
  private key(uri: vscode.Uri) {
    return uri.toString();
  }
  private error(error: unknown): never {
    if (error instanceof ApiError && error.status === 409)
      throw vscode.FileSystemError.Unavailable(error.message);
    if (error instanceof ApiError && error.status === 404)
      throw vscode.FileSystemError.FileNotFound(error.message);
    throw error;
  }
  watch(): vscode.Disposable {
    return new vscode.Disposable(() => {});
  }
  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    if (uri.path === "/")
      return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
    try {
      const { userId, path } = remoteTarget(uri);
      const parent = path.split("/").slice(0, -1).join("/");
      const entries = await this.api.request<{ entries: Entry[] }>(
        this.api.query("/tree", { userId, ...(parent && { path: parent }) }),
      );
      const entry = entries.entries.find(
        (item) => item.name === path.split("/").at(-1),
      );
      if (!entry) throw vscode.FileSystemError.FileNotFound(uri);
      return {
        type:
          entry.type === "directory"
            ? vscode.FileType.Directory
            : vscode.FileType.File,
        ctime: 0,
        mtime: Date.now(),
        size: 0,
      };
    } catch (error) {
      return this.error(error);
    }
  }
  async readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
    try {
      const { userId, path } = remoteTarget(uri);
      const result = await this.api.request<{ entries: Entry[] }>(
        this.api.query("/tree", { userId, ...(path && { path }) }),
      );
      return result.entries.map((e) => [
        e.name,
        e.type === "directory"
          ? vscode.FileType.Directory
          : vscode.FileType.File,
      ]);
    } catch (error) {
      return this.error(error);
    }
  }
  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    try {
      const result = await this.api.request<{
        content: string;
        version: string;
      }>(this.api.query("/file", remoteTarget(uri)));
      this.versions.set(this.key(uri), result.version);
      return Buffer.from(result.content, "utf8");
    } catch (error) {
      return this.error(error);
    }
  }
  async writeFile(
    uri: vscode.Uri,
    content: Uint8Array,
    options: { create: boolean; overwrite: boolean },
  ): Promise<void> {
    try {
      const value = Buffer.from(content).toString("utf8");
      const version = this.versions.get(this.key(uri));
      if (!version && !options.create)
        throw vscode.FileSystemError.FileNotFound(uri);
      const result = await this.api.request<{ version: string }>(
        "/file",
        version ? "PUT" : "POST",
        { ...remoteTarget(uri), content: value, ...(version && { version }) },
      );
      this.versions.set(this.key(uri), result.version);
      this.events.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    } catch (error) {
      this.error(error);
    }
  }
  async delete(uri: vscode.Uri): Promise<void> {
    try {
      const version =
        this.versions.get(this.key(uri)) ||
        (
          await this.api.request<{ version: string }>(
            this.api.query("/file", remoteTarget(uri)),
          )
        ).version;
      await this.api.request("/file", "DELETE", {
        ...remoteTarget(uri),
        version,
      });
      this.versions.delete(this.key(uri));
      this.events.fire([{ type: vscode.FileChangeType.Deleted, uri }]);
    } catch (error) {
      this.error(error);
    }
  }
  async rename(oldUri: vscode.Uri, newUri: vscode.Uri): Promise<void> {
    try {
      const version =
        this.versions.get(this.key(oldUri)) ||
        (
          await this.api.request<{ version: string }>(
            this.api.query("/file", remoteTarget(oldUri)),
          )
        ).version;
      await this.api.request("/rename", "POST", {
        ...remoteTarget(oldUri),
        newPath: remoteTarget(newUri).path,
        version,
      });
      this.versions.delete(this.key(oldUri));
      this.events.fire([
        { type: vscode.FileChangeType.Deleted, uri: oldUri },
        { type: vscode.FileChangeType.Created, uri: newUri },
      ]);
    } catch (error) {
      this.error(error);
    }
  }
  createDirectory(): void {
    throw vscode.FileSystemError.NoPermissions(
      "Create a file with a nested path to add folders.",
    );
  }
  invalidate(userId: string, path: string) {
    const uri = remoteUri(userId, path);
    // Keep the opened document and its recorded version intact. The next save checks for conflicts.
    this.events.fire([
      {
        type: vscode.FileChangeType.Changed,
        uri: uri.with({
          path: uri.path.split("/").slice(0, -1).join("/") || "/",
        }),
      },
    ]);
  }
  dispose() {
    this.events.dispose();
  }
}
