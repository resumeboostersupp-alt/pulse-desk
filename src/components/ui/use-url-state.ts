import { useEffect, useState } from "react";
import { readParam, withParam } from "@/lib/url-state";

/**
 * useState for a filter that lives in the address (?name=value); see src/lib/url-state.ts. Read once the page is in
 * the browser (the server draws the default), written with replaceState so a filter change adds no history entry.
 */
export function useUrlState<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    setValue(readParam(window.location.search, name, allowed, fallback));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const set = (next: T) => {
    setValue(next);
    try {
      const q = withParam(window.location.search, name, next, fallback);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${q}${window.location.hash}`);
    } catch {
      /* the address stays as it was */
    }
  };
  return [value, set];
}

/** A free-text filter in the address (a sector name): read back trimmed to 60 characters; "" is the default. */
export function useUrlText(name: string): [string, (next: string) => void] {
  const [value, setValue] = useState("");
  useEffect(() => {
    setValue((new URLSearchParams(window.location.search).get(name) ?? "").trim().slice(0, 60));
  }, [name]);
  const set = (next: string) => {
    setValue(next);
    try {
      const q = withParam(window.location.search, name, next.trim().slice(0, 60), "");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${q}${window.location.hash}`);
    } catch {
      /* the address stays as it was */
    }
  };
  return [value, set];
}
