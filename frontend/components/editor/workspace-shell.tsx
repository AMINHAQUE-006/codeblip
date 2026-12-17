"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import { Group, Panel, Separator } from "react-resizable-panels";
import {
  Code2,
  Users,
  Megaphone,
  PanelLeft,
  Settings2,
  Files,
  Radio,
  Send,
  ShieldCheck,
  DoorOpen,
  Copy,
  Check,
  ChevronRight,
} from "lucide-react";
import {
  workspaceRequest,
  WorkspaceError,
  type Announcement,
  type Context,
  type Environment,
} from "@/lib/workspace-api";
import { ClassroomTools } from "./classroom-tools";
import { FileExplorer } from "./file-explorer";
import { CodeEditor, type Settings } from "./code-editor";
import { OutputPanel } from "./output-panel";
import { useBuffers, dirty } from "./use-buffers";

export function WorkspaceShell({ room }: { room: string }) {
  const [ctx, setCtx] = useState<Context | null>(null),
    [messages, setMessages] = useState<Announcement[]>([]),
    [online, setOnline] = useState(false);
  const [error, notify] = useState(""),
    [target, setTarget] = useState(""),
    [revision, bump] = useState(0),
    [announcement, setAnnouncement] = useState("");
  const current = useRef(target);
  const reload = useCallback(async () => {
    const [context, feed] = await Promise.all([
      workspaceRequest<Context>(room, "context"),
      workspaceRequest<{ announcements: Announcement[] }>(
        room,
        "announcements",
      ),
    ]);
    setCtx(context);
    setMessages(feed.announcements);
    setTarget((id) =>
      context.participants.some((p) => p.id === id) ? id : context.userId,
    );
  }, [room]);
  useEffect(() => {
    current.current = target;
  }, [target]);
  useEffect(() => {
    let live = true;
    const handle = (e: unknown) => {
      if (!live) return;
      notify(e instanceof Error ? e.message : "Unable to connect.");
      if (e instanceof WorkspaceError && [401, 403].includes(e.status))
        setOnline(false);
    };
    const context = () => {
      if (live) void reload().catch(handle);
    };
    context();
    const socket = io({
      path: "/api/ide/socket.io",
      auth: { roomId: room },
      transports: ["polling", "websocket"],
    });
    socket.on("connect", () => {
      setOnline(true);
      context();
      bump((v) => v + 1);
    });
    socket.on("disconnect", (reason) => {
      setOnline(false);
      if (reason === "io server disconnect") context();
    });
    socket.on("connect_error", () => {
      setOnline(false);
      context();
    });
    socket.on("presenceChanged", context);
    socket.on("membershipChanged", context);
    socket.on("announcement", (a: Announcement) => {
      setAnnouncement(a.text);
      context();
    });
    socket.on("workspaceChanged", (e: { userId: string }) => {
      if (e.userId === current.current) bump((v) => v + 1);
    });
    const focus = () => {
      context();
      bump((v) => v + 1);
    };
    window.addEventListener("focus", focus);
    return () => {
      live = false;
      socket.disconnect();
      window.removeEventListener("focus", focus);
    };
  }, [room, reload]);
  if (!ctx || !target)
    return (
      <main className="page-wrap">
        <h2>Classroom workspace</h2>
        <p role="status">{error || "Opening classroom…"}</p>
        {error && <Link href="/">Return to classroom</Link>}
      </main>
    );
  return (
    <Workspace
      key={room + "/" + target}
      {...{
        ctx,
        target,
        messages,
        online,
        revision,
        error,
        notify,
        setTarget,
        announcement,
        setAnnouncement,
      }}
      refresh={() => {
        bump((v) => v + 1);
        void reload().catch((e) => notify(e.message));
      }}
    />
  );
}
type Props = {
  ctx: Context;
  target: string;
  messages: Announcement[];
  online: boolean;
  revision: number;
  error: string;
  notify: (s: string) => void;
  setTarget: (s: string) => void;
  refresh: () => void;
  announcement: string;
  setAnnouncement: (s: string) => void;
};
const labels: Record<Environment, string> = {
  "html-css-js": "HTML / CSS / JS",
  react: "React",
  nodejs: "Node.js",
};
function Workspace({
  ctx,
  target,
  messages,
  online,
  revision,
  error,
  notify,
  setTarget,
  refresh,
  announcement,
  setAnnouncement,
}: Props) {
  const router = useRouter();
  const room = ctx.room.id,
    owner = ctx.role === "owner",
    person = ctx.participants.find((p) => p.id === target);
  const buf = useBuffers(room, target, notify);
  const { refreshAll, open } = buf;
  const [side, setSide] = useState(true),
    [expanded, setExpanded] = useState(false),
    [panel, setPanel] = useState(""),
    [mobile, setMobile] = useState("Editor");
  const [copied, setCopied] = useState(false),
    [environment, setEnvironment] = useState<Environment>(ctx.room.environment),
    [problems, setProblems] = useState<string[]>([]);
  const [settings, setSettings] = useState<Settings>(() => {
    const initial = {
      font: 14,
      wrap: false,
      dark: document.documentElement.dataset.theme === "dark",
    };
    try {
      return {
        ...initial,
        ...JSON.parse(localStorage.getItem("codeblip-editor-settings") || "{}"),
      };
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    const path =
      ctx.room.environment === "react"
        ? "src/main.jsx"
        : ctx.room.environment === "nodejs"
          ? "index.js"
          : "index.html";
    void open(path).catch((e) => {
      if (!(e instanceof WorkspaceError && e.status === 404)) notify(e.message);
    });
  }, [ctx.room.environment, open, notify]);
  useEffect(() => {
    void refreshAll().catch((e) => notify(e.message));
  }, [revision, refreshAll, notify]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (buf.active) void buf.save(buf.active.path);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [buf]);
  function change(values: Partial<Settings>) {
    const next = { ...settings, ...values };
    setSettings(next);
    localStorage.setItem("codeblip-editor-settings", JSON.stringify(next));
  }
  function switchTo(id: string) {
    if (id !== target && buf.canLeave()) {
      setTarget(id);
      notify("");
    }
  }
  async function leave() {
    if (
      !confirm("Leave this room? Your workspace files will be kept.") ||
      !buf.canLeave()
    )
      return;
    try {
      await workspaceRequest(room, "leave", "POST", {});
      router.push("/");
    } catch (e) {
      notify(String(e));
    }
  }
  function toggle(name: string) {
    setPanel((v) => (v === name ? "" : name));
    if (name === "Announcements") setAnnouncement("");
  }
  return (
    <main
      className="web-ide"
      data-theme={settings.dark ? "dark" : "light"}
      data-mobile={mobile}
      data-side={side}
      data-expanded={expanded}
    >
      <header className="ide-header">
        <Link
          href="/"
          onClick={(e) => {
            if (!buf.canLeave()) e.preventDefault();
          }}
          className="brand"
          aria-label="CodeBlip classroom"
        >
          <span className="brand-mark">
            <Code2 size={20} />
          </span>
          CodeBlip
        </Link>
        <ChevronRight className="crumb-arrow" />
        <strong className="room-title">{ctx.room.name}</strong>
        <select
          aria-label="Execution environment"
          value={environment}
          onChange={(e) => setEnvironment(e.target.value as Environment)}
        >
          {Object.entries(labels).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <div className="header-actions">
          {ctx.room.code && (
            <button
              title="Copy invite code"
              onClick={() =>
                void navigator.clipboard
                  .writeText(ctx.room.code!)
                  .then(() => setCopied(true))
                  .catch(() => notify("Invite code " + ctx.room.code))
              }
            >
              {copied ? <Check /> : <Copy />}
              <code>{ctx.room.code.match(/.{1,4}/g)?.join("-")}</code>
            </button>
          )}
          <button
            aria-label="Participants"
            title="Participants and sharing"
            onClick={() => toggle("Participants")}
          >
            <Users />
            {ctx.participants.length}
          </button>
          <button
            aria-label="Announcements"
            title="Announcements"
            onClick={() => toggle("Announcements")}
          >
            <Megaphone />
          </button>
          {owner && (
            <button
              aria-label="Starter files"
              title="Distribute starter files"
              onClick={() => toggle("Starter files")}
            >
              <Send />
            </button>
          )}
          <button
            aria-label="Editor settings"
            title="Editor settings"
            onClick={() => toggle("Settings")}
          >
            <Settings2 />
          </button>
          <button
            aria-label={owner ? "Return to classroom" : "Leave classroom"}
            title={owner ? "Return to classroom" : "Leave classroom"}
            onClick={() =>
              owner ? buf.canLeave() && router.push("/") : void leave()
            }
          >
            <DoorOpen />
          </button>
        </div>
      </header>
      <div className="workspace-strip">
        <button
          aria-label="Toggle explorer"
          onClick={() => {
            setSide((v) => !v);
            setMobile("Files");
          }}
        >
          <PanelLeft />
        </button>
        <span>Viewing workspace</span>
        {owner ? (
          <select
            aria-label="Viewing workspace"
            value={target}
            onChange={(e) => switchTo(e.target.value)}
          >
            {ctx.participants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.id === ctx.userId ? " (you)" : ""}
              </option>
            ))}
          </select>
        ) : (
          <strong>{person?.name}</strong>
        )}
        <button
          className="sharing"
          title="Workspace sharing"
          onClick={() => toggle("Participants")}
        >
          <ShieldCheck />
          {target !== ctx.userId
            ? "Editing participant workspace"
            : "Room owner access"}
        </button>
        <span className={"connection " + (online ? "connected" : "")}>
          <i />
          {online ? "Connected" : "Disconnected"}
        </span>
      </div>
      {error && (
        <div role="alert" className="notice">
          {error}
          <a href="/login">Log in</a>
          <button onClick={() => notify("")}>Dismiss</button>
        </div>
      )}
      {announcement && (
        <div role="status" className="notice">
          <Megaphone />
          {announcement}
          <button onClick={() => toggle("Announcements")}>
            View announcements
          </button>
        </div>
      )}
      <div className="mobile-nav">
        {["Files", "Editor", "Output"].map((x) => (
          <button
            aria-pressed={x === mobile}
            key={x}
            onClick={() => {
              setMobile(x);
              if (x === "Files") setSide(true);
            }}
          >
            {x}
          </button>
        ))}
      </div>
      <Group className="workspace-panels" orientation="horizontal">
        <Panel className="files-panel" defaultSize="15%" minSize="12%">
          <FileExplorer
            room={room}
            userId={target}
            revision={revision}
            tabs={buf.tabs}
            active={buf.active?.path}
            open={async (p) => {
              await open(p);
              setMobile("Editor");
            }}
            refresh={refresh}
            notify={notify}
          />
        </Panel>
        <Separator className="resize left-resize" />
        <Panel className="editor-panel" defaultSize="47%" minSize="20%">
          <CodeEditor
            {...buf}
            userId={target}
            room={room}
            settings={settings}
            onProblems={setProblems}
          />
        </Panel>
        <Separator className="resize right-resize" />
        <Panel className="preview-panel" defaultSize="38%" minSize="18%">
          <OutputPanel
            room={room}
            userId={target}
            tabs={buf.tabs}
            environment={environment}
            problems={problems}
            expanded={expanded}
            toggle={() => setExpanded((v) => !v)}
          />
        </Panel>
      </Group>
      <footer className="ide-status">
        <span>
          <Files />
          {person?.name}
        </span>
        <span>
          <Radio />
          {buf.tabs.some((t) => t.remote !== undefined)
            ? "Conflict"
            : buf.tabs.some((t) => t.saving)
              ? "Saving…"
              : buf.tabs.some(dirty)
                ? "Unsaved changes"
                : "Saved"}
        </span>
        <span>{buf.active?.path}</span>
        <span>UTF-8</span>
      </footer>
      {panel === "Settings" ? (
        <section className="room-drawer">
          <header>
            <h2>Editor settings</h2>
            <button onClick={() => setPanel("")}>×</button>
          </header>
          <label>
            Font size
            <input
              type="number"
              min={10}
              max={32}
              value={settings.font}
              onChange={(e) =>
                change({
                  font: Math.min(32, Math.max(10, Number(e.target.value))),
                })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.wrap}
              onChange={(e) => change({ wrap: e.target.checked })}
            />{" "}
            Word wrap
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.dark}
              onChange={(e) => change({ dark: e.target.checked })}
            />{" "}
            Dark theme
          </label>
        </section>
      ) : (
        panel && (
          <ClassroomTools
            key={panel}
            panel={panel}
            ctx={ctx}
            tabs={buf.tabs}
            entries={messages}
            close={() => setPanel("")}
            switchTo={switchTo}
            target={target}
            notify={notify}
            leave={() => void leave()}
          />
        )
      )}
    </main>
  );
}
