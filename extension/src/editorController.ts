import * as vscode from "vscode";
import { ApiClient, type Context } from "./apiClient";
import { remoteTarget, remoteUri, type RemoteFiles } from "./fileManager";

export async function openRemote(userId: string, filePath: string) {
  await vscode.window.showTextDocument(
    await vscode.workspace.openTextDocument(remoteUri(userId, filePath)),
    { preview: false },
  );
}
async function ensureClean(uri: vscode.Uri) {
  const dirty = vscode.workspace.textDocuments.find(
    (d) => d.uri.toString() === uri.toString() && d.isDirty,
  );
  if (dirty) {
    vscode.window.showWarningMessage(
      "Save or discard your unsaved changes before changing this file.",
    );
    return false;
  }
  return true;
}
export async function createFile(
  files: RemoteFiles,
  userId: string,
  parent = "",
) {
  const name = await vscode.window.showInputBox({
    title: "Create participant file",
    prompt: "Path relative to this folder",
    validateInput: (value) =>
      !value ||
      value.startsWith("/") ||
      value.includes("..") ||
      value.includes("\\")
        ? "Enter a relative file path."
        : null,
  });
  if (!name) return;
  const uri = remoteUri(userId, [parent, name].filter(Boolean).join("/"));
  await files.writeFile(uri, Buffer.alloc(0), {
    create: true,
    overwrite: false,
  });
  await openRemote(userId, remoteTarget(uri).path);
}
export async function renameFile(files: RemoteFiles, uri: vscode.Uri) {
  if (!(await ensureClean(uri))) return;
  const old = remoteTarget(uri);
  const name = await vscode.window.showInputBox({
    title: "Rename participant file",
    value: old.path,
    validateInput: (value) =>
      !value ||
      value.startsWith("/") ||
      value.includes("..") ||
      value.includes("\\")
        ? "Enter a relative file path."
        : null,
  });
  if (!name || name === old.path) return;
  await files.rename(uri, remoteUri(old.userId, name));
}
export async function deleteFile(files: RemoteFiles, uri: vscode.Uri) {
  if (!(await ensureClean(uri))) return;
  const answer = await vscode.window.showWarningMessage(
    `Delete ${remoteTarget(uri).path}?`,
    { modal: true },
    "Delete",
  );
  if (answer === "Delete") await files.delete(uri);
}
export async function pushFile(
  api: ApiClient,
  context: Context,
  selectedUserId?: string,
) {
  const name = await vscode.window.showInputBox({
    title: "Push starter file",
    prompt: "Destination path, e.g. exercises/task.js",
    validateInput: (value) =>
      !value ||
      value.startsWith("/") ||
      value.includes("..") ||
      value.includes("\\")
        ? "Enter a relative file path."
        : null,
  });
  if (!name) return;
  const targets = context.participants.filter((p) => p.role === "participant");
  const choices = [
    { label: "All participants", id: "all" },
    ...targets.map((p) => ({ label: p.name, id: p.id })),
  ];
  const picked = selectedUserId
    ? { id: selectedUserId }
    : await vscode.window.showQuickPick(choices, {
        placeHolder: "Choose recipients",
      });
  if (!picked) return;
  const documents = vscode.workspace.textDocuments.filter(
    (d) => d.uri.scheme === "file" && !d.isClosed,
  );
  const source = await vscode.window.showQuickPick(
    [
      { label: "Enter text", value: "text" },
      ...documents.map((d) => ({ label: d.fileName, value: d.uri.toString() })),
    ],
    { placeHolder: "Starter file content" },
  );
  if (!source) return;
  const content =
    source.value === "text"
      ? await vscode.window.showInputBox({
          title: "Starter file content",
          prompt: "For larger files, open a local file in the editor first.",
        })
      : (
          await vscode.workspace.openTextDocument(
            vscode.Uri.parse(source.value),
          )
        ).getText();
  if (content === undefined) return;
  const result = await api.request<{
    results: { userId: string; status: string }[];
  }>("/push", "POST", {
    path: name,
    content,
    userIds: picked.id === "all" ? targets.map((p) => p.id) : [picked.id],
  });
  const skipped = result.results.filter((r) => r.status === "exists").length;
  vscode.window.showInformationMessage(
    `Starter file created for ${result.results.length - skipped} participant(s).${skipped ? ` ${skipped} existing file(s) skipped.` : ""}`,
  );
}
