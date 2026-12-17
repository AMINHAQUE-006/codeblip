"use client";
import { useState } from "react";
import type { BufferTab } from "./use-buffers";
import {
  workspaceRequest,
  type Announcement,
  type Context,
} from "@/lib/workspace-api";
export function ClassroomTools({
  panel,
  ctx,
  entries,
  tabs,
  close,
  switchTo,
  target,
  notify,
  leave,
}: {
  panel: string;
  ctx: Context;
  entries: Announcement[];
  tabs: BufferTab[];
  close: () => void;
  switchTo: (id: string) => void;
  target: string;
  notify: (s: string) => void;
  leave: () => void;
}) {
  const [text, setText] = useState(""),
    [path, setPath] = useState(""),
    [content, setContent] = useState(""),
    [recipients, setRecipients] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState("");
  const owner = ctx.role === "owner";
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (panel === "Announcements") {
        await workspaceRequest(ctx.room.id, "announcements", "POST", { text });
        setText("");
      } else {
        const { results } = await workspaceRequest<{
          results: { userId: string; status: string }[];
        }>(ctx.room.id, "push", "POST", { userIds: recipients, path, content });
        setResult(
          results
            .map(
              (r) =>
                (ctx.participants.find((p) => p.id === r.userId)?.name ??
                  "Participant") +
                " · " +
                r.status,
            )
            .join("\n"),
        );
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : "Classroom action failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="room-drawer" aria-label={panel}>
      <header>
        <h2>{panel}</h2>
        <button aria-label="Close classroom panel" onClick={close}>
          ×
        </button>
      </header>
      {panel === "Participants" && (
        <>
          <p>Each workspace is shared with the room owner.</p>
          <ul>
            {ctx.participants.map((p) => (
              <li key={p.id}>
                <div>
                  <b>{p.name}</b>
                  <small>
                    {p.role} · {p.online ? "Online" : "Offline"}
                  </small>
                </div>
                {(owner || p.id === ctx.userId) && (
                  <button
                    disabled={target === p.id}
                    onClick={() => switchTo(p.id)}
                  >
                    {target === p.id ? "Viewing" : "Open"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {ctx.role === "participant" && (
            <button onClick={leave}>Leave classroom</button>
          )}
        </>
      )}
      {panel === "Announcements" && (
        <>
          {owner && (
            <form onSubmit={submit}>
              <label>
                Message
                <textarea
                  required
                  maxLength={2000}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Send announcement
              </button>
            </form>
          )}
          {entries.length ? (
            <ul>
              {entries.map((a) => (
                <li key={a.id}>
                  <div>
                    <small>{new Date(a.createdAt).toLocaleString()}</small>
                    {a.text}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p>No announcements yet.</p>
          )}
        </>
      )}
      {panel === "Starter files" && owner && (
        <form onSubmit={submit}>
          {tabs.length > 0 && (
            <label>
              Use an open file
              <select
                defaultValue=""
                onChange={(e) => {
                  const tab = tabs.find((t) => t.path === e.target.value);
                  if (tab) {
                    setPath(tab.path);
                    setContent(tab.draft);
                  }
                }}
              >
                <option value="">Choose a file</option>
                {tabs.map((t) => (
                  <option key={t.path}>{t.path}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Choose a local text file
            <input
              type="file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  if (f.size > 700000) {
                    notify("Choose a file under 700 KB.");
                    return;
                  }
                  setPath(f.name);
                  setContent(await f.text());
                }
              }}
            />
          </label>
          <label>
            Destination path
            <input
              required
              value={path}
              onChange={(e) => setPath(e.target.value)}
            />
          </label>
          <label>
            Starter content
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </label>
          <fieldset>
            <legend>Recipients</legend>
            <button
              type="button"
              onClick={() =>
                setRecipients(
                  ctx.participants
                    .filter((p) => p.role === "participant")
                    .map((p) => p.id),
                )
              }
            >
              Select all participants
            </button>
            {ctx.participants
              .filter((p) => p.role !== "owner")
              .map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={recipients.includes(p.id)}
                    onChange={(e) =>
                      setRecipients((v) =>
                        e.target.checked
                          ? [...v, p.id]
                          : v.filter((id) => id !== p.id),
                      )
                    }
                  />
                  {p.name}
                </label>
              ))}
          </fieldset>
          <button className="primary" disabled={busy || !recipients.length}>
            Distribute starter file
          </button>
          <pre role="status">{result}</pre>
        </form>
      )}
    </section>
  );
}
