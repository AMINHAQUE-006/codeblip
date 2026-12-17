"use client";
import { useEffect, useRef, useState } from "react";
import {
  Play,
  RotateCw,
  Square,
  Maximize2,
  Minimize2,
  Monitor,
  Terminal,
  CircleAlert,
  Trash2,
} from "lucide-react";
import { workspaceRequest, type Environment } from "@/lib/workspace-api";
import { buildPreview } from "@/lib/browser-preview";
import { dirty, type BufferTab } from "./use-buffers";
export function OutputPanel({
  room,
  userId,
  environment,
  tabs,
  problems,
  expanded,
  toggle,
}: {
  room: string;
  userId: string;
  environment: Environment;
  tabs: BufferTab[];
  problems: string[];
  expanded: boolean;
  toggle: () => void;
}) {
  const [tab, setTab] = useState("Browser"),
    [html, setHtml] = useState(""),
    [logs, setLogs] = useState<string[]>([]),
    [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [runId, setRunId] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null),
    generation = useRef(0);
  useEffect(() => {
    const runs = generation;
    const receive = (e: MessageEvent) => {
      const data = e.data;
      if (
        e.origin !== "null" ||
        !frame.current ||
        e.source !== frame.current.contentWindow ||
        data?.channel !== "codeblip-output" ||
        typeof data.text !== "string"
      )
        return;
      const msg = data.text.slice(0, 4000);
      setLogs((l) => [...l.slice(-499), msg]);
      if (data.level === "error") setErrors((v) => [...v.slice(-199), msg]);
    };
    window.addEventListener("message", receive);
    return () => {
      runs.current++;
      window.removeEventListener("message", receive);
    };
  }, []);
  async function run() {
    const id = ++generation.current;
    setBusy(true);
    setLogs([]);
    setErrors([]);
    setHtml("");
    try {
      if (environment === "nodejs") {
        if (tabs.some((t) => dirty(t) || t.saving))
          throw new Error("Save your files before running Node.js.");
        const result = await workspaceRequest<{
          output: string;
          exitCode: number;
        }>(room, "run", "POST", { userId });
        if (id !== generation.current) return;
        setLogs([result.output]);
        if (result.exitCode)
          setErrors(["Process exited with code " + result.exitCode]);
        setTab("Console");
      } else {
        const { files } = await workspaceRequest<{
          files: Record<string, string>;
        }>(room, "project?" + new URLSearchParams({ userId }));
        for (const t of tabs) files[t.path] = t.draft;
        const doc = await buildPreview(files, environment === "react");
        if (id !== generation.current) return;
        setRunId(id);
        setHtml(doc);
        setTab("Browser");
      }
    } catch (e) {
      if (id === generation.current) {
        setErrors([e instanceof Error ? e.message : "Execution failed."]);
        setTab("Problems");
      }
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  const count = errors.length + problems.length;
  return (
    <section className="output-pane">
      <div className="pane-heading">
        <b>Output</b>
        <span className="tools">
          <button
            className="run-button"
            disabled={busy}
            onClick={() => void run()}
          >
            <Play />
            {busy ? "Running…" : "Run code"}
          </button>
          <button
            title="Reload preview"
            disabled={busy}
            onClick={() => void run()}
          >
            <RotateCw />
          </button>
          <button
            title="Stop preview"
            disabled={!html && (!busy || environment === "nodejs")}
            onClick={() => {
              generation.current++;
              setHtml("");
              setBusy(false);
            }}
          >
            <Square />
          </button>
          <button
            title={expanded ? "Restore panels" : "Expand preview"}
            onClick={toggle}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </span>
      </div>
      <div className="output-tabs">
        {[
          [Monitor, "Browser"],
          [Terminal, "Console"],
          [CircleAlert, "Problems"],
        ].map(([I, name]) => {
          const Icon = I as typeof Monitor;
          return (
            <button
              key={String(name)}
              aria-pressed={tab === name}
              onClick={() => setTab(String(name))}
            >
              <Icon />
              {String(name)}
              {name === "Problems" && count > 0 ? " (" + count + ")" : ""}
            </button>
          );
        })}
      </div>
      {html && (
        <iframe
          key={runId}
          hidden={tab !== "Browser"}
          ref={frame}
          title="Project preview"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={html}
        />
      )}
      {tab === "Browser" && !html && (
        <div className="pane-empty">
          <Monitor size={30} />
          <strong>{busy ? "Starting project…" : "Browser preview"}</strong>
          <span>
            {environment === "nodejs"
              ? "Run Node.js to view its console output."
              : "Run your project to see its output."}
          </span>
        </div>
      )}
      {tab === "Console" && (
        <div className="output-log">
          <button onClick={() => setLogs([])}>
            <Trash2 /> Clear console
          </button>
          {logs.length ? (
            logs.map((l, i) => <pre key={i}>{l}</pre>)
          ) : (
            <p>No console output.</p>
          )}
        </div>
      )}
      {tab === "Problems" && (
        <div className="output-log">
          {count ? (
            [...errors, ...problems].map((l, i) => <pre key={i}>{l}</pre>)
          ) : (
            <p>No problems reported.</p>
          )}
        </div>
      )}
    </section>
  );
}
