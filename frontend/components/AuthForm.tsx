"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  UserRound,
  SquareTerminal,
} from "lucide-react";
import { request, errorMessage } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await request("/auth/" + mode, values);
      window.location.replace("/");
    } catch (error) {
      setError(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="eyebrow">
        <SquareTerminal size={16} /> Coding classroom
      </div>
      <h1>
        {signup ? "Create an account" : "Welcome back"}
        <em>.</em>
      </h1>
      <p className="intro">
        {signup
          ? "Join CodeBlip to create or join a coding room."
          : "Log in to your CodeBlip workspace."}
      </p>
      <form onSubmit={submit} className="auth-form" key={mode}>
        {signup && (
          <label className="field">
            <span>Full name</span>
            <span className="input">
              <UserRound size={18} />
              <input
                name="name"
                autoComplete="name"
                placeholder="Your name"
                required
                maxLength={80}
              />
            </span>
          </label>
        )}
        <label className="field">
          <span>Email address</span>
          <span className="input">
            <Mail size={18} />
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              required
              maxLength={254}
            />
          </span>
        </label>
        <label className="field">
          <span>Password</span>
          <span className="input">
            <LockKeyhole size={18} />
            <input
              name="password"
              type={visible ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              placeholder={
                signup ? "At least 8 characters" : "Enter your password"
              }
              minLength={signup ? 8 : 1}
              maxLength={128}
              required
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              aria-pressed={visible}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary main-submit" disabled={busy}>
          {busy && <span className="loading loading-spinner loading-xs" />}
          {busy
            ? signup
              ? "Creating account…"
              : "Logging in…"
            : signup
              ? "Create account"
              : "Log in"}
        </button>
      </form>
      <p className="switch-auth">
        {signup ? "Already have an account?" : "New to CodeBlip?"}{" "}
        <Link href={signup ? "/login" : "/signup"}>
          {signup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </>
  );
}
