"use client";
import { Shell } from "@/components/Shell";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Shell>
      <h1>Classroom unavailable</h1>
      <p className="intro">
        Check that the local API and MongoDB are running, then try again.
      </p>
      <button className="btn btn-primary" onClick={reset}>
        Try again
      </button>
    </Shell>
  );
}
