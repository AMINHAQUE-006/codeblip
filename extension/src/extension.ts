import * as vscode from "vscode";
import {
  ApiClient,
  type Announcement,
  type Context,
  type Entry,
  type Session,
} from "./apiClient";
import { RemoteFiles, remoteUri } from "./fileManager";
import {
  createFile,
  deleteFile,
  openRemote,
  pushFile,
  renameFile,
} from "./editorController";
import { SocketClient } from "./socketClient";

class Node extends vscode.TreeItem {
  constructor(
    label: string,
    readonly kind: string,
    readonly userId = "",
    readonly filePath = "",
    collapsible = false,
  ) {
    super(
      label,
      collapsible
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    this.contextValue = kind;
  }
}

class ClassroomTree implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  context?: Context;
  announcements: Announcement[] = [];
  connected = false;
  constructor(private readonly api: ApiClient) {}
  async refresh() {
    this.context = await this.api.request<Context>("/context");
    this.announcements = (
      await this.api.request<{ announcements: Announcement[] }>(
        "/announcements",
      )
    ).announcements;
    this.changed.fire(undefined);
  }
  fire() {
    this.changed.fire(undefined);
  }
  getTreeItem(node: Node) {
    return node;
  }
  async getChildren(node?: Node): Promise<Node[]> {
    const context = this.context;
    if (!context) return [new Node("Open a room from CodeBlip", "info")];
    if (!node) {
      const room = new Node(context.room.name, "info");
      room.description = context.room.environment;
      room.iconPath = new vscode.ThemeIcon("organization");
      const status = new Node(
        this.connected ? "Connected" : "Disconnected",
        "info",
      );
      status.iconPath = new vscode.ThemeIcon(
        this.connected ? "circle-filled" : "circle-outline",
        new vscode.ThemeColor(
          this.connected ? "testing.iconPassed" : "testing.iconFailed",
        ),
      );
      const people = new Node("Participants", "people", "", "", true);
      people.description = String(context.participants.length);
      people.iconPath = new vscode.ThemeIcon("account");
      const announcements = new Node(
        "Announcements",
        "announcements",
        "",
        "",
        true,
      );
      announcements.description = String(this.announcements.length);
      announcements.iconPath = new vscode.ThemeIcon("megaphone");
      const roots = [room, status, people, announcements];
      if (context.role === "participant") {
        const leave = new Node("Leave room", "leave");
        leave.iconPath = new vscode.ThemeIcon("sign-out");
        leave.command = { command: "codeblip.leave", title: "Leave room" };
        roots.push(leave);
      }
      return roots;
    }
    if (node.kind === "people")
      return context.participants.map((p) => {
        const person = new Node(
          p.name,
          context.role === "owner" ? "participant" : "person",
          p.id,
          "",
          context.role === "owner",
        );
        person.description = `${p.role === "owner" ? "Admin" : "Participant"} · ${p.online ? "online" : "offline"}`;
        person.iconPath = new vscode.ThemeIcon(
          p.online ? "person-filled" : "person",
        );
        return person;
      });
    if (node.kind === "announcements")
      return this.announcements.map((a) => {
        const entry = new Node(a.text, "info");
        entry.description = new Date(a.createdAt).toLocaleString();
        entry.tooltip = a.text;
        return entry;
      });
    if (node.kind === "participant" || node.kind === "remoteDirectory") {
      const result = await this.api.request<{ entries: Entry[] }>(
        this.api.query("/tree", {
          userId: node.userId,
          ...(node.filePath && { path: node.filePath }),
        }),
      );
      return result.entries
        .sort((a, b) =>
          a.type === b.type
            ? a.name.localeCompare(b.name)
            : a.type === "directory"
              ? -1
              : 1,
        )
        .map((e) => {
          const filePath = [node.filePath, e.name].filter(Boolean).join("/");
          const child = new Node(
            e.name,
            e.type === "directory" ? "remoteDirectory" : "remoteFile",
            node.userId,
            filePath,
            e.type === "directory",
          );
          child.iconPath = new vscode.ThemeIcon(
            e.type === "directory" ? "folder" : "file-code",
          );
          if (e.type === "file")
            child.command = {
              command: "codeblip.openFile",
              title: "Open Participant File",
              arguments: [child],
            };
          return child;
        });
    }
    return [];
  }
  dispose() {
    this.changed.dispose();
  }
}

async function loadSession(): Promise<Session | undefined> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!root) return;
  try {
    const value = JSON.parse(
      Buffer.from(
        await vscode.workspace.fs.readFile(
          vscode.Uri.joinPath(root, ".codeblip", "session.json"),
        ),
      ).toString("utf8"),
    ) as Session;
    if (
      !/^[a-f0-9]{64}$/.test(value.token) ||
      !/^https?:$/.test(new URL(value.apiUrl).protocol)
    )
      return;
    return value;
  } catch {
    return;
  }
}

export async function activate(extensionContext: vscode.ExtensionContext) {
  const status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    50,
  );
  status.text = "$(organization) CodeBlip";
  status.tooltip = "Open a CodeBlip room to connect";
  status.show();
  extensionContext.subscriptions.push(status);
  const session = await loadSession();
  if (!session) return;
  const api = new ApiClient(session);
  const files = new RemoteFiles(api);
  const tree = new ClassroomTree(api);
  extensionContext.subscriptions.push(
    files,
    tree,
    vscode.workspace.registerFileSystemProvider("codeblip", files, {
      isCaseSensitive: true,
    }),
    vscode.window.registerTreeDataProvider("codeblip.classroom", tree),
  );
  const run = (name: string, action: (...args: any[]) => Promise<void>) =>
    extensionContext.subscriptions.push(
      vscode.commands.registerCommand(
        "codeblip." + name,
        async (...args: any[]) => {
          try {
            await action(...args);
          } catch (error) {
            vscode.window.showErrorMessage(
              error instanceof Error
                ? error.message
                : "Classroom action failed.",
            );
          }
        },
      ),
    );
  run("refresh", () => tree.refresh());
  run("announce", async () => {
    if (tree.context?.role !== "owner") return;
    const text = await vscode.window.showInputBox({
      title: "Send announcement",
      prompt: "Message to everyone in this room",
      validateInput: (value) =>
        value.length > 2000 ? "Use up to 2000 characters." : null,
    });
    if (text?.trim()) {
      await api.request("/announcements", "POST", { text });
      await tree.refresh();
    }
  });
  run("push", async (node?: Node) => {
    if (tree.context?.role === "owner") {
      await pushFile(api, tree.context, node?.userId);
      tree.fire();
    }
  });
  run("openFile", async (node: Node) => openRemote(node.userId, node.filePath));
  run("createFile", async (node: Node) => {
    await createFile(
      files,
      node.userId,
      node.kind === "remoteDirectory" ? node.filePath : "",
    );
    tree.fire();
  });
  run("renameFile", async (node: Node) => {
    await renameFile(files, remoteUri(node.userId, node.filePath));
    tree.fire();
  });
  run("deleteFile", async (node: Node) => {
    await deleteFile(files, remoteUri(node.userId, node.filePath));
    tree.fire();
  });
  run("leave", async () => {
    if (tree.context?.role !== "participant") return;
    if (
      (await vscode.window.showWarningMessage(
        "Leave this room? Your workspace files will be kept.",
        { modal: true },
        "Leave",
      )) !== "Leave"
    )
      return;
    await api.request("/leave", "POST", {});
    vscode.window.showInformationMessage(
      "You left the room. Return to CodeBlip to join another room.",
    );
    await vscode.env.openExternal(vscode.Uri.parse("http://localhost:3000"));
  });
  try {
    await tree.refresh();
  } catch (error) {
    status.text = "$(error) CodeBlip disconnected";
    vscode.window.showWarningMessage(
      error instanceof Error ? error.message : "Could not connect to CodeBlip.",
    );
  }
  void vscode.commands.executeCommand(
    "setContext",
    "codeblip.isOwner",
    tree.context?.role === "owner",
  );
  if (tree.context)
    status.text = `$(organization) ${tree.context.room.name} · connecting`;
  const socket = new SocketClient(session, (event, data) => {
    if (event === "connect" || event === "disconnect" || event === "error") {
      tree.connected = event === "connect";
      status.text = `$(organization) ${tree.context?.room.name || "CodeBlip"} · ${tree.connected ? "connected" : "disconnected"}`;
      status.tooltip = event === "error" ? data : status.text;
      tree.fire();
    } else if (event === "workspaceChanged") {
      if (tree.context?.role === "owner") {
        files.invalidate(data.userId, data.path);
        tree.fire();
      }
    } else void tree.refresh().catch(() => {});
  });
  extensionContext.subscriptions.push({ dispose: () => socket.dispose() });
}

export function deactivate() {}
