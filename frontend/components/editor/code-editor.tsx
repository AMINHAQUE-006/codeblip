"use client";
import Editor, { loader, type Monaco } from "@monaco-editor/react";
import { useEffect, useRef } from "react";
import { dirty, type BufferTab } from "./use-buffers";
loader.config({ paths: { vs: "/editor-assets/vs" } });
export type Settings = { font: number; wrap: boolean; dark: boolean };
export function CodeEditor({
  room,
  userId,
  tabs,
  active,
  select,
  close,
  edit,
  save,
  resolve,
  settings,
  onProblems,
}: {
  room: string;
  userId: string;
  tabs: BufferTab[];
  active?: BufferTab;
  select: (p: string) => void;
  close: (p: string) => void;
  edit: (p: string, v: string) => void;
  save: (p: string) => Promise<void>;
  resolve: (p: string, merge: boolean) => void;
  settings: Settings;
  onProblems: (values: string[]) => void;
}) {
  const monaco = useRef<Monaco | null>(null);
  const prefix = "file:///classroom/" + room + "/" + userId + "/";
  const uri = (name: string) =>
    prefix + name.split("/").map(encodeURIComponent).join("/");
  useEffect(
    () => () => {
      for (const m of monaco.current?.editor.getModels() ?? [])
        if (m.uri.toString().startsWith(prefix)) m.dispose();
    },
    [prefix],
  );
  useEffect(() => {
    const keep = new Set(
      tabs.map(
        (t) => prefix + t.path.split("/").map(encodeURIComponent).join("/"),
      ),
    );
    for (const m of monaco.current?.editor.getModels() ?? [])
      if (m.uri.toString().startsWith(prefix) && !keep.has(m.uri.toString()))
        m.dispose();
  }, [tabs, prefix]);
  return (
    <section className="code-pane">
      <div className="editor-tabs">
        {tabs.map((t) => (
          <div
            key={t.path}
            className={active?.path === t.path ? "current" : ""}
          >
            <button title={t.path} onClick={() => select(t.path)}>
              {t.path.split("/").at(-1)}
              {dirty(t) ? " •" : ""}
            </button>
            <button
              aria-label={"Close " + t.path}
              onClick={() => close(t.path)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {active ? (
        <>
          <div className="file-crumb">
            <span>{active.path}</span>
            <button
              onClick={() => void save(active.path)}
              disabled={active.saving || active.remote !== undefined}
            >
              {active.saving ? "Saving…" : "Save"}
            </button>
          </div>
          {active.remote !== undefined && (
            <div role="alert" className="conflict">
              <strong>
                {active.remote
                  ? "Another save changed this file."
                  : "This file was removed or renamed."}
              </strong>
              {active.remote ? (
                <>
                  <details>
                    <summary>Compare saved version</summary>
                    <pre>{active.remote.content}</pre>
                  </details>
                  <p>
                    Edit your draft below to merge, then accept the new base
                    version.
                  </p>
                  <button onClick={() => resolve(active.path, true)}>
                    Save merged draft
                  </button>
                  <button onClick={() => resolve(active.path, false)}>
                    Use saved version
                  </button>
                </>
              ) : (
                <>
                  <p>Copy your draft before closing it.</p>
                  <button onClick={() => resolve(active.path, false)}>
                    Discard draft
                  </button>
                </>
              )}
            </div>
          )}
          <div className="monaco-host">
            <Editor
              path={uri(active.path)}
              value={active.draft}
              keepCurrentModel
              saveViewState
              theme={settings.dark ? "vs-dark" : "light"}
              onMount={(ed, m) => {
                monaco.current = m;
                ed.focus();
              }}
              onChange={(v) => edit(active.path, v ?? "")}
              onValidate={(markers) =>
                onProblems(
                  markers.map(
                    (m) => "Line " + m.startLineNumber + " · " + m.message,
                  ),
                )
              }
              options={{
                fontSize: settings.font,
                wordWrap: settings.wrap ? "on" : "off",
                automaticLayout: true,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                padding: { top: 14 },
                tabSize: 2,
                bracketPairColorization: { enabled: true },
              }}
            />
          </div>
        </>
      ) : (
        <div className="pane-empty">Open a file from the explorer.</div>
      )}
    </section>
  );
}
