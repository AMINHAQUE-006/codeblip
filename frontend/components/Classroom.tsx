"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  DoorOpen,
  FolderCode,
  Hash,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import {
  request,
  errorMessage,
  type Room,
  type Entry,
  type User,
} from "@/lib/api";
import { environments } from "./Environments";

export function Classroom({ user }: { user: User }) {
  const create = useRef<HTMLDialogElement>(null);
  const history = useRef<HTMLDialogElement>(null);
  const attempt = useRef({ signature: "", id: "" });
  const [rooms, setRooms] = useState<Room[]>([]);
  const [listError, setListError] = useState("");
  const [loadingList, setLoadingList] = useState(false);
  const [errorPath, setErrorPath] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [chosen, setChosen] = useState("html-css-js");

  async function refreshRooms() {
    setLoadingList(true);
    setListError("");
    try {
      setRooms((await request<{ rooms: Room[] }>("/rooms")).rooms);
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setLoadingList(false);
    }
  }
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        setBusy(false);
        setError("");
        create.current?.close();
        history.current?.close();
      }
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  async function enter(path: string, data: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    setErrorPath(path);
    try {
      const entry = await request<Entry>(path, data);
      if (path === "/rooms") attempt.current = { signature: "", id: "" };
      window.location.assign(entry.editorPath);
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }

  function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(
      new FormData(event.currentTarget).get("name") || "",
    ).trim();
    const signature = JSON.stringify([name, chosen]);
    if (attempt.current.signature !== signature)
      attempt.current = { signature, id: crypto.randomUUID() };
    void enter("/rooms", {
      name,
      environment: chosen,
      requestId: attempt.current.id,
    });
  }
  function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void enter("/rooms/join", {
      code: new FormData(event.currentTarget).get("code"),
    });
  }
  async function copy(room: Room) {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(room.id);
    } catch {
      setListError("Select and copy the room code below.");
    }
  }
  const problem = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
  return (
    <>
      <div className="eyebrow">
        <SquareTerminal size={16} /> Coding classroom
      </div>
      <h1>
        Your classroom<em>.</em>
      </h1>
      <p className="intro">
        Welcome, {user.name.split(/\s+/)[0]}. Create a room or enter a code to
        open your personal coding workspace.
      </p>
      <button
        className="btn btn-primary create-trigger"
        disabled={busy}
        onClick={() => {
          setError("");
          create.current?.showModal();
        }}
      >
        <Plus size={19} /> Create room
      </button>
      <form className="join-form" onSubmit={joinRoom}>
        <label className="field" htmlFor="room-code">
          Join with a room code
        </label>
        <div className="join-row">
          <label className="input">
            <Hash size={17} />
            <input
              id="room-code"
              name="code"
              placeholder="Room code"
              required
              maxLength={20}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </label>
          <button className="btn btn-outline" disabled={busy}>
            {busy ? "Opening…" : "Join room"}
          </button>
        </div>
      </form>
      {errorPath === "/rooms/join" && problem}
      <button
        className="rooms-link"
        onClick={() => {
          setError("");
          setCopied("");
          history.current?.showModal();
          void refreshRooms();
        }}
      >
        <FolderCode size={17} /> Your rooms and invite codes
      </button>
      <dialog
        className="modal"
        ref={create}
        aria-labelledby="create-title"
        onClose={() => setError("")}
      >
        <div className="modal-box">
          <button
            className="close-btn"
            aria-label="Close create room"
            onClick={() => create.current?.close()}
          >
            <X size={20} />
          </button>
          <span className="dialog-symbol">
            <FolderCode />
          </span>
          <h2 id="create-title">Create a room</h2>
          <p className="muted">
            Choose the starter files everyone will begin with.
          </p>
          <form onSubmit={createRoom} className="modal-form">
            <label className="field">
              Room name
              <span className="input">
                <input
                  name="name"
                  placeholder="e.g. JavaScript foundations"
                  maxLength={80}
                  required
                />
              </span>
            </label>
            <fieldset>
              <legend>Coding environment</legend>
              <div className="env-options">
                {environments.map(({ id, label, color, icon: Icon }) => (
                  <label
                    key={id}
                    className={
                      "env-option " + (id === chosen ? "selected" : "")
                    }
                  >
                    <span className={"env-icon " + color}>
                      <Icon size={19} />
                    </span>
                    {label}
                    <input
                      className="radio radio-primary radio-sm"
                      type="radio"
                      name="environment"
                      value={id}
                      checked={chosen === id}
                      onChange={() => setChosen(id)}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            {problem}
            <button className="btn btn-primary main-submit" disabled={busy}>
              {busy ? "Opening workspace…" : "Create room"}
            </button>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button aria-label="Close create room">Close</button>
        </form>
      </dialog>
      <dialog
        className="modal"
        ref={history}
        aria-labelledby="rooms-title"
        onClose={() => setError("")}
      >
        <div className="modal-box">
          <button
            className="close-btn"
            aria-label="Close room list"
            onClick={() => history.current?.close()}
          >
            <X size={20} />
          </button>
          <span className="dialog-symbol">
            <FolderCode />
          </span>
          <h2 id="rooms-title">Your rooms</h2>
          <p className="muted">Copy an invite code or reopen your workspace.</p>
          {loadingList ? (
            <p role="status" className="list-note">
              Loading rooms…
            </p>
          ) : rooms.length ? (
            <ul className="room-list">
              {rooms.map((room) => (
                <li key={room.id}>
                  <div>
                    <strong>{room.name}</strong>
                    <small>
                      {
                        environments.find((e) => e.id === room.environment)
                          ?.label
                      }{" "}
                      · {room.roomRole}
                    </small>
                  </div>
                  <div className="room-actions">
                    <code>{room.code}</code>
                    <button
                      className="icon-btn"
                      aria-label={"Copy code for " + room.name}
                      onClick={() => copy(room)}
                    >
                      {copied === room.id ? (
                        <Check size={16} />
                      ) : (
                        <Copy size={16} />
                      )}
                    </button>
                    <button
                      className="btn btn-sm btn-outline"
                      disabled={busy}
                      onClick={() => enter("/rooms/" + room.id + "/open", {})}
                    >
                      <DoorOpen size={15} /> Open
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            !listError && (
              <p className="list-note">
                Rooms you create or join will appear here.
              </p>
            )
          )}
          {listError && (
            <p className="form-error" role="alert">
              {listError}
            </p>
          )}
          {problem}
          <span className="sr-only" role="status">
            {copied ? "Room code copied." : ""}
          </span>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button aria-label="Close room list">Close</button>
        </form>
      </dialog>
    </>
  );
}
