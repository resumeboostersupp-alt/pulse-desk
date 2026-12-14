// The React half of browser error reporting (src/lib/client-errors.ts). The head script does the listening and the
// sending; this marks the page as started (React hydrated), which the head script's watchdog checks 20 s after load,
// and gives React-side code one way to report (a section whose read timed out). Draws nothing.
import { useEffect } from "react";
import { isDeadlineError, SECTION_DEADLINE_MS, withDeadline } from "@/lib/deadline";

type Reporter = (kind: string, message: string, stack?: string) => void;

/** Sends one report through the head script's reporter; does nothing where it is missing (tests, old HTML). */
export function reportClientError(kind: string, message: string, stack = ""): void {
  if (typeof window === "undefined") return;
  try {
    (window as { __pdReport?: Reporter }).__pdReport?.(kind, message, stack);
  } catch {
    /* reporting never breaks the page */
  }
}

export function ClientWatch() {
  useEffect(() => {
    (window as { __pdHydrated?: boolean }).__pdHydrated = true;
  }, []);
  return null;
}

/**
 * A section's read with a deadline (src/lib/deadline.ts): past it, the read rejects with "<what> did not answer in N s",
 * which the section's own catch shows, and the browser reports a "section-timeout" (never more than the head script's
 * limits allow).
 */
export function readWithin<T>(promise: Promise<T>, what: string, ms: number = SECTION_DEADLINE_MS): Promise<T> {
  return withDeadline(promise, ms, what).catch((e: unknown) => {
    if (isDeadlineError(e)) reportClientError("section-timeout", (e as Error).message);
    throw e;
  });
}
