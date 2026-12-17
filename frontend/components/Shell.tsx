"use client";
import Link from "next/link";
import Image from "next/image";
import { useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  CircleHelp,
  CodeXml,
  FolderCode,
  LogOut,
  Monitor,
  Moon,
  SquareTerminal,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { Environments } from "./Environments";
import { errorMessage, request, type User } from "@/lib/api";

function Brand() {
  return (
    <Link className="brand" href="/" aria-label="CodeBlip home">
      <span className="brand-mark">
        <Terminal size={26} strokeWidth={2.7} />
      </span>
      CodeBlip
    </Link>
  );
}

function Header({ user }: { user?: User }) {
  const help = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggleTheme = () => {
    const theme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    document.cookie =
      "codeblip_theme=" + theme + "; Path=/; Max-Age=31536000; SameSite=Lax";
  };
  async function logout() {
    setBusy(true);
    try {
      await request("/auth/logout", {});
      window.location.replace("/login");
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Brand />
        <nav aria-label="Classroom tools">
          <button
            className="help-link"
            onClick={() => help.current?.showModal()}
          >
            <CircleHelp size={17} />
            <span>How it works</span>
          </button>
          <span className="nav-divider" />
          <button
            className="theme-trigger btn btn-ghost btn-square"
            aria-label="Switch color theme"
            onClick={toggleTheme}
          >
            <Moon size={19} className="on-light" />
            <Sun size={19} className="on-dark" />
          </button>
          {user && (
            <details className="dropdown dropdown-end profile">
              <summary className="profile-trigger" aria-label="Account menu">
                <span className="avatar-initial">
                  {user.name.trim().slice(0, 1).toUpperCase()}
                </span>
                <ChevronDown size={14} />
              </summary>
              <div className="dropdown-content account-box">
                <strong>{user.name}</strong>
                <small>{user.email}</small>
                <button disabled={busy} onClick={logout}>
                  <LogOut size={16} /> {busy ? "Logging out…" : "Log out"}
                </button>
                {error && <p role="alert">{error}</p>}
              </div>
            </details>
          )}
        </nav>
      </div>
      <dialog ref={help} className="modal" aria-labelledby="help-title">
        <div className="modal-box">
          <button
            className="close-btn"
            aria-label="Close help"
            onClick={() => help.current?.close()}
          >
            <X size={20} />
          </button>
          <span className="dialog-symbol">
            <SquareTerminal />
          </span>
          <h2 id="help-title">How CodeBlip works</h2>
          <ol className="steps-list">
            <li>Log in or create a classroom account.</li>
            <li>
              Create a room and choose its environment, or join with a room
              code.
            </li>
            <li>
              Your personal files open in the classroom editor. Select Run code to preview your project.
            </li>
          </ol>
          <p className="muted">
            Return to the classroom to copy your room code or reopen a
            workspace.
          </p>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button aria-label="Close help">Close</button>
        </form>
      </dialog>
    </header>
  );
}

function Preview() {
  return (
    <figure className="preview-window">
      <div className="window-chrome">
        <span className="window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>
          <SquareTerminal size={13} /> workspace.preview
        </span>
        <span aria-hidden="true" />
      </div>
      <div className="preview-stage">
        <Image
          src="/terminal.webp"
          alt="A mint-green retro coding terminal and keyboard"
          width={1024}
          height={1024}
          loading="eager"
          sizes="(max-width: 760px) 90vw, 420px"
        />
      </div>
      <figcaption>
        <span className="caption-icon">
          <FolderCode size={21} />
        </span>
        <div>
          <strong>Your personal workspace</strong>
          <small>Your files, editor and preview in one workspace.</small>
        </div>
      </figcaption>
    </figure>
  );
}

export function Shell({
  children,
  user,
}: {
  children: ReactNode;
  user?: User;
}) {
  return (
    <div className="app-shell">
      <Header user={user} />
      <main className="page-wrap">
        <div className="hero-layout">
          <section className="main-action">{children}</section>
          <Preview />
        </div>
        <Environments />
      </main>
      <footer className="footer-bar">
        <div>
          <span>
            <CodeXml size={17} /> CodeBlip
          </span>
          <span>
            <Monitor size={14} /> Local classroom
          </span>
        </div>
      </footer>
    </div>
  );
}
