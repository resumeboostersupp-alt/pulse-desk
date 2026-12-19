import type { ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { reportClientError } from "@/components/client-watch";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

export function AppErrorComponent({ error }: ErrorComponentProps) {
  // clientwatch: every time this page is shown, the browser reports it (src/lib/client-errors.ts, kind "boundary").
  useEffect(() => {
    reportClientError("boundary", errorMessage(error), error instanceof Error ? (error.stack ?? "") : "");
  }, [error]);
  return (
    <main
      className={
        "flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center " +
        "bg-bg text-fg"
      }
    >
      <span className="text-down" aria-hidden="true">
        <TriangleAlert className="size-10" strokeWidth={2} />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm break-words text-muted">
        {errorMessage(error)}
      </p>
    </main>
  );
}
