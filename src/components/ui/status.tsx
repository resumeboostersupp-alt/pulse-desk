import type { ReactNode } from "react";

/** The one way to say a list is loading, empty or failed. Loading keeps a fixed height so the page does not jump. */
export function Status({ kind, children }: { kind: "loading" | "empty" | "error"; children: ReactNode }) {
  return (
    <p role={kind === "error" ? "alert" : kind === "loading" ? "status" : undefined} className={`flex min-h-14 items-center gap-2 px-4 py-4 text-sm sm:px-5 ${kind === "error" ? "text-down" : "text-muted"}`}>
      {kind === "loading" && <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-muted" aria-hidden="true" />}
      {kind === "error" && <span aria-hidden="true">!</span>}
      <span>{children}</span>
    </p>
  );
}
