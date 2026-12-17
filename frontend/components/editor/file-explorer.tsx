"use client";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  FilePlus2,
  FolderPlus,
  RefreshCw,
  MoreHorizontal,
} from "lucide-react";
import {
  workspaceRequest,
  fileQuery,
  type Entry,
  type StoredFile,
} from "@/lib/workspace-api";
import { dirty, type BufferTab } from "./use-buffers";

type Props = {
  room: string;
  userId: string;
  revision: number;
  tabs: BufferTab[];
  active?: string;
  open: (p: string) => Promise<void>;
  refresh: () => void;
  notify: (s: string) => void;
};
type Item = { path: string; type: Entry["type"] };
export function FileExplorer(props: Props) {
  const [menu, setMenu] = useState<Item | null>(null);
  const { room, userId, notify, refresh } = props;
  async function action(kind: string, item: Item) {
    setMenu(null);
    try {
      const name = item.path;
      const folder =
        item.type === "directory"
          ? name
          : name.split("/").slice(0, -1).join("/");
      if (kind === "new file" || kind === "new folder") {
        const path = prompt(
          kind === "new file" ? "New file path" : "New folder path",
          folder ? folder + "/" : "",
        );
        if (!path) return;
        await workspaceRequest(
          room,
          kind === "new file" ? "file" : "folder",
          "POST",
          { userId, path, ...(kind === "new file" && { content: "" }) },
        );
        if (kind === "new file") await props.open(path);
      } else {
        if (
          props.tabs.some(
            (t) =>
              (t.path === name || t.path.startsWith(name + "/")) &&
              (dirty(t) || t.saving),
          )
        )
          throw new Error("Save or close changes under this path first.");
        const tab = props.tabs.find((t) => t.path === name);
        const version =
          item.type === "file"
            ? (
                tab ??
                (await workspaceRequest<StoredFile>(
                  room,
                  "file?" + fileQuery(userId, name),
                ))
              ).version
            : undefined;
        if (kind === "rename") {
          const newPath = prompt("Rename path", name);
          if (!newPath || newPath === name) return;
          await workspaceRequest(room, "rename", "POST", {
            userId,
            path: name,
            newPath,
            version,
          });
        } else if (confirm("Delete " + name + "?"))
          await workspaceRequest(
            room,
            item.type === "file" ? "file" : "folder",
            "DELETE",
            { userId, path: name, version },
          );
      }
      refresh();
    } catch (e) {
      notify(e instanceof Error ? e.message : "File operation failed.");
    }
  }
  const root: Item = { path: "", type: "directory" };
  return (
    <aside className="files-pane">
      <div className="pane-heading">
        <b>Explorer</b>
        <span className="tools">
          <button
            title="New file"
            aria-label="New file"
            onClick={() => void action("new file", root)}
          >
            <FilePlus2 />
          </button>
          <button
            title="New folder"
            aria-label="New folder"
            onClick={() => void action("new folder", root)}
          >
            <FolderPlus />
          </button>
          <button title="Refresh workspace" onClick={refresh}>
            <RefreshCw />
          </button>
        </span>
      </div>
      <Directory {...props} folder="" menu={setMenu} />
      {menu && (
        <div className="file-actions">
          <b>{menu.path}</b>
          {["new file", "new folder", "rename", "delete"].map((a) => (
            <button key={a} onClick={() => void action(a, menu)}>
              {a}
            </button>
          ))}
          <button onClick={() => setMenu(null)}>Cancel</button>
        </div>
      )}
    </aside>
  );
}
function Directory(
  props: Props & { folder: string; menu: (item: Item) => void },
) {
  const { room, userId, folder, revision } = props;
  const [entries, setEntries] = useState<Entry[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    workspaceRequest<{ entries: Entry[] }>(
      room,
      "tree?" + fileQuery(userId, folder),
    )
      .then(({ entries }) => {
        if (live) {
          setEntries(
            entries.sort(
              (a, b) =>
                a.type.localeCompare(b.type) || a.name.localeCompare(b.name),
            ),
          );
          setError("");
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [room, userId, folder, revision]);
  if (error || loading)
    return <small role="status">{error || "Loading files…"}</small>;
  return (
    <ul className="file-tree">
      {!entries.length && (
        <li>
          <small>Empty folder</small>
        </li>
      )}
      {entries.map((e) => {
        const path = folder ? folder + "/" + e.name : e.name,
          dir = e.type === "directory",
          isOpen = expanded.includes(path);
        const Icon = dir
          ? isOpen
            ? FolderOpen
            : Folder
          : e.name.endsWith(".json")
            ? FileJson
            : /\.(jsx?|tsx?|css|html)$/.test(e.name)
              ? FileCode2
              : FileText;
        return (
          <li key={path}>
            <div
              className={
                "file-row " + (props.active === path ? "selected" : "")
              }
              onContextMenu={(event) => {
                event.preventDefault();
                props.menu({ path, type: e.type });
              }}
            >
              <button
                title={path}
                onClick={() =>
                  dir
                    ? setExpanded((v) =>
                        isOpen ? v.filter((x) => x !== path) : [...v, path],
                      )
                    : void props
                        .open(path)
                        .catch((e) => props.notify(e.message))
                }
              >
                {dir && (isOpen ? <ChevronDown /> : <ChevronRight />)}
                <Icon className={dir ? "folder-icon" : "code-icon"} />
                <span>{e.name}</span>
                {props.tabs.some((t) => t.path === path && dirty(t)) && " •"}
              </button>
              <button
                aria-label={"Actions for " + path}
                className="file-more"
                onClick={() => props.menu({ path, type: e.type })}
              >
                <MoreHorizontal />
              </button>
            </div>
            {dir && isOpen && <Directory {...props} folder={path} />}
          </li>
        );
      })}
    </ul>
  );
}
