import { useEffect } from "react";
import { shouldReloadForStaleChunk, STALE_RELOAD_KEY, staleReloadUrl, withoutReloadParam } from "@/lib/stale-build";

/**
 * The React half of the stale-build guard (src/lib/stale-build.ts). The script in <head> does the listening, the
 * message and the reload; this tidies the `_r` figure out of the address once the reloaded page is up, and keeps the
 * older one-reload answer to "vite:preloadError" for a page whose head script is missing (a kept copy of older HTML).
 */
export function StaleBuildReload() {
  useEffect(() => {
    const clean = withoutReloadParam(window.location.href);
    if (clean) window.history.replaceState(window.history.state, "", clean);
    if ((window as { __pdStaleGuard?: boolean }).__pdStaleGuard) return;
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
      window.location.replace(staleReloadUrl(window.location.href, Date.now()));
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);
  return null;
}
