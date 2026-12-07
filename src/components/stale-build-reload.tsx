import { useEffect } from "react";
import { shouldReloadForStaleChunk, STALE_RELOAD_KEY } from "@/lib/stale-build";

/** Reloads the page once when a code chunk of an older build is gone after a deploy (src/lib/stale-build.ts). */
export function StaleBuildReload() {
  useEffect(() => {
    const onPreloadError = (event: Event) => {
      let last: string | null = null;
      try {
        last = window.sessionStorage.getItem(STALE_RELOAD_KEY);
      } catch { /* a private window has no storage: reload at most as often as the error shows */ }
      if (!shouldReloadForStaleChunk(Date.now(), last)) return;
      try {
        window.sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
      } catch {
        return; // without storage there is no loop guard, so the error is shown instead
      }
      event.preventDefault();
      window.location.reload();
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);
  return null;
}
